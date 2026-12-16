use axum::{
  extract::{DefaultBodyLimit, Multipart},
  http::StatusCode,
  routing::{get, post},
  Json, Router,
};
use serde::{Deserialize, Serialize};
use std::{
  cmp::Reverse,
  fmt::Display,
  path::{Path, PathBuf},
};
use tokio::fs;
use tower_http::{cors::CorsLayer,services::ServeDir};

const REPO_DIR: &str = "./repo";
const MAX_ARCHIVES: usize = 5;
//these folders never go into an archive: the archive itself and the source copy
const KEEP_DIRS: [&str; 2] = ["archive", "src"];

#[derive(Serialize, Deserialize)]
struct PkgList {
  pkgs: Vec<String>,
}

#[derive(Deserialize)]
struct PkgManifest {
  name: String,
  version: Vec<u32>,
}

#[derive(Serialize)]
struct PkgInfo {
  name: String,
  version: String,
  archived: Vec<String>,
}

type ApiError = (StatusCode, String);
type ApiResult<T> = Result<T, ApiError>;

fn internal(e: impl Display) -> ApiError {
  (StatusCode::INTERNAL_SERVER_ERROR, e.to_string())
}

fn bad_request(e: impl Display) -> ApiError {
  (StatusCode::BAD_REQUEST, e.to_string())
}

fn version_string(v: &[u32]) -> String {
  v.iter().map(|n| n.to_string()).collect::<Vec<_>>().join(".")
}

fn parse_version(s: &str) -> Vec<u32> {
  s.split('.').filter_map(|part| part.parse().ok()).collect()
}

fn valid_package_name(name: &str) -> bool {
  !name.is_empty()
    && name
      .chars()
      .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn safe_filename(name: &str) -> Option<String> {
  let bad = name.is_empty()
    || name == "."
    || name == ".."
    || name.contains('/')
    || name.contains('\\');
  if bad {
    None
  } else {
    Some(name.to_string())
  }
}

async fn read_manifest(pkg_dir: &Path) -> ApiResult<PkgManifest> {
  let text = fs::read_to_string(pkg_dir.join("pkg.json"))
    .await
    .map_err(internal)?;
  serde_json::from_str(&text).map_err(internal)
}

async fn archived_versions(pkg_dir: &Path) -> Vec<String> {
  let Ok(mut entries) = fs::read_dir(pkg_dir.join("archive")).await else {
    return Vec::new(); // no archive folder yet
  };
  let mut names = Vec::new();
  while let Ok(Some(entry)) = entries.next_entry().await {
    names.push(entry.file_name().to_string_lossy().to_string());
  }
  names.sort_by_key(|n| Reverse(parse_version(n)));
  names
}

async fn archive_current(pkg_dir: &Path, current: &PkgManifest) -> ApiResult<()> {
  let archive_dir = pkg_dir
    .join("archive")
    .join(version_string(&current.version));
  fs::create_dir_all(&archive_dir).await.map_err(internal)?;

  let mut entries = fs::read_dir(pkg_dir).await.map_err(internal)?;
  while let Some(entry) = entries.next_entry().await.map_err(internal)? {
    if KEEP_DIRS.contains(&entry.file_name().to_string_lossy().as_ref()) {
      continue; // don't move the archive into itself, keep src for archive_src
    }
    fs::rename(entry.path(), archive_dir.join(entry.file_name()))
      .await
      .map_err(internal)?;
  }
  Ok(())
}

//old sources go to archive/<version>/src so src/pkg.json survives the upload
async fn archive_src(pkg_dir: &Path, current: &PkgManifest) -> ApiResult<()> {
  let src_dir = pkg_dir.join("src");
  if !src_dir.is_dir() {
    return Ok(());
  }
  let archive_src_dir = pkg_dir
    .join("archive")
    .join(version_string(&current.version))
    .join("src");
  fs::create_dir_all(&archive_src_dir).await.map_err(internal)?;

  let mut entries = fs::read_dir(&src_dir).await.map_err(internal)?;
  while let Some(entry) = entries.next_entry().await.map_err(internal)? {
    fs::rename(entry.path(), archive_src_dir.join(entry.file_name()))
      .await
      .map_err(internal)?;
  }
  let _ = fs::remove_dir(&src_dir).await; // gone already if it was empty
  Ok(())
}

async fn prune_archive(pkg_dir: &Path) -> ApiResult<()> {
  for old in archived_versions(pkg_dir).await.into_iter().skip(MAX_ARCHIVES) {
    fs::remove_dir_all(pkg_dir.join("archive").join(old))
      .await
      .map_err(internal)?;
  }
  Ok(())
}

async fn register_in_pkglist(name: &str) -> ApiResult<()> {
  let path = PathBuf::from(REPO_DIR).join("pkglist.json");
  let text = fs::read_to_string(&path).await.map_err(internal)?;
  let mut list: PkgList = serde_json::from_str(&text).map_err(internal)?;

  let entry = format!("./{name}/pkg.json");
  if !list.pkgs.contains(&entry) {
    list.pkgs.push(entry);
    let out = serde_json::to_string_pretty(&list).map_err(internal)?;
    fs::write(&path, out).await.map_err(internal)?;
  }
  Ok(())
}

async fn list_packages() -> ApiResult<Json<Vec<PkgInfo>>> {
  let text = fs::read_to_string(format!("{REPO_DIR}/pkglist.json"))
    .await
    .map_err(internal)?;
  let list: PkgList = serde_json::from_str(&text).map_err(internal)?;

  let mut out = Vec::new();
  for entry in list.pkgs {
    // "./neofetch/pkg.json" -> "neofetch"
    let Some(name) = Path::new(&entry)
      .parent()
      .and_then(|p| p.file_name())
      .and_then(|n| n.to_str())
    else {
      continue;
    };

    let pkg_dir = PathBuf::from(REPO_DIR).join(name);
    if let Ok(manifest) = read_manifest(&pkg_dir).await {
      out.push(PkgInfo {
        name: manifest.name,
        version: version_string(&manifest.version),
        archived: archived_versions(&pkg_dir).await,
      });
    }
  }
  Ok(Json(out))
}

async fn upload_package(mut multipart: Multipart) -> ApiResult<String> {
  let mut name = String::new();
  let mut files: Vec<(String, Vec<u8>)> = Vec::new();

  while let Some(field) = multipart.next_field().await.map_err(bad_request)? {
    let field_name = field.name().unwrap_or("").to_string();
    match field_name.as_str() {
      "name" => name = field.text().await.map_err(bad_request)?,
      "files" => {
        let raw = field.file_name().unwrap_or("").to_string();
        let filename = safe_filename(&raw).ok_or_else(|| bad_request("invalid file name"))?;
        let bytes = field.bytes().await.map_err(bad_request)?;
        files.push((filename, bytes.to_vec()));
      }
      _ => {}
    }
  }

  if !valid_package_name(&name) {
    return Err(bad_request("invalid package name"));
  }
  let manifest_bytes = files
    .iter()
    .find(|(n, _)| n == "pkg.json")
    .map(|(_, bytes)| bytes)
    .ok_or_else(|| bad_request("pkg.json is required"))?;
  let new_manifest: PkgManifest = serde_json::from_slice(manifest_bytes).map_err(bad_request)?;
  if new_manifest.name != name {
    return Err(bad_request("name does not match pkg.json"));
  }

  let pkg_dir = PathBuf::from(REPO_DIR).join(&name);
  if pkg_dir.exists() {
    let current = read_manifest(&pkg_dir).await?;
    if current.version == new_manifest.version {
      return Err((
        StatusCode::CONFLICT,
        format!("version {} already exists", version_string(&current.version)),
      ));
    }
    archive_current(&pkg_dir, &current).await?;
    archive_src(&pkg_dir, &current).await?;
  } else {
    fs::create_dir_all(&pkg_dir).await.map_err(internal)?;
  }

  let src_dir = pkg_dir.join("src");
  fs::create_dir_all(&src_dir).await.map_err(internal)?;
  for (filename, bytes) in &files {
    fs::write(pkg_dir.join(filename), bytes)
      .await
      .map_err(internal)?;
    // keep src a copy of the current files, pkg.json included
    fs::write(src_dir.join(filename), bytes)
      .await
      .map_err(internal)?;
  }
  prune_archive(&pkg_dir).await?;
  register_in_pkglist(&name).await?;

  Ok(format!(
    "Uploaded {} {}",
    name,
    version_string(&new_manifest.version)
  ))
}


// use tower_http::{cors::CorsLayer, services::ServeDir};

#[tokio::main]
async fn main() {
  let site = ServeDir::new("static").fallback(ServeDir::new(REPO_DIR));

  let app = Router::new()
    .route("/api/packages", get(list_packages))
    .route("/api/packages/upload", post(upload_package))
    .layer(DefaultBodyLimit::max(50 * 1024 * 1024)) // 50 MB
    .nest_service("/repo", ServeDir::new(REPO_DIR))
    .fallback_service(site)
    .layer(CorsLayer::permissive()); //must come last, layers only wrap routes/fallbacks added before them

  let listener = tokio::net::TcpListener::bind("127.0.0.1:3000")
    .await
    .unwrap();
  println!("Listening on http://127.0.0.1:3000");
  axum::serve(listener, app).await.unwrap();
}