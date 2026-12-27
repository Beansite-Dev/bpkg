use axum::{
  body::Body,
  extract::{DefaultBodyLimit, Multipart, Path as AxumPath},
  http::{Request, StatusCode},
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
  path: String,
  version: String,
  archived: Vec<String>,
}

#[derive(Deserialize)]
struct SrcUpload {
  name: String,
}

#[derive(Serialize)]
struct SrcPkgInfo {
  name: String,
  current: Option<String>,
  src: String,
  newer: bool,
  files: Vec<String>,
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

// compare like 1.2.0 vs 1.2, missing parts count as 0
fn version_newer(a: &[u32], b: &[u32]) -> bool {
  let len = a.len().max(b.len());
  for i in 0..len {
    let x = a.get(i).copied().unwrap_or(0);
    let y = b.get(i).copied().unwrap_or(0);
    if x != y {
      return x > y;
    }
  }
  false
}

fn valid_package_name(name: &str) -> bool {
  !name.is_empty()
    && name
      .chars()
      .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn valid_project_path(name: &str) -> bool {
  if name.is_empty() || name.starts_with('/') || name.starts_with('.') {
    return false;
  }
  name.split('/').all(|part| !part.is_empty() && valid_package_name(part))
    && !name.contains("\\")
    && !name.split('/').any(|part| part == "." || part == "..")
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
    // "./group/sub/pkg.json" -> "group/sub"
    let trimmed = entry.trim_start_matches("./");
    let Some(parent) = Path::new(trimmed).parent() else { continue; };
    let Some(rel) = parent.to_str() else { continue; };
    if rel.is_empty() { continue; }

    let pkg_dir = PathBuf::from(REPO_DIR).join(rel);
    if let Ok(manifest) = read_manifest(&pkg_dir).await {
      out.push(PkgInfo {
        name: manifest.name,
        path: rel.to_string(),
        version: version_string(&manifest.version),
        archived: archived_versions(&pkg_dir).await,
      });
    }
  }
  Ok(Json(out))
}

async fn src_files(src_dir: &Path) -> Vec<(String, Vec<u8>)> {
  let Ok(mut entries) = fs::read_dir(src_dir).await else {
    return Vec::new();
  };
  let mut out = Vec::new();
  while let Ok(Some(entry)) = entries.next_entry().await {
    let ok_type = entry.file_type().await.map(|t| t.is_file()).unwrap_or(false);
    if !ok_type {
      continue;
    }
    let name = entry.file_name().to_string_lossy().to_string();
    if safe_filename(&name).is_none() {
      continue;
    }
    if let Ok(bytes) = fs::read(entry.path()).await {
      out.push((name, bytes));
    }
  }
  out.sort_by(|a, b| a.0.cmp(&b.0));
  out
}

async fn collect_src_projects(base: &Path, prefix: &str, out: &mut Vec<String>) {
  let Ok(mut entries) = fs::read_dir(base).await else { return; };
  while let Ok(Some(entry)) = entries.next_entry().await {
    let is_dir = entry.file_type().await.map(|t| t.is_dir()).unwrap_or(false);
    if !is_dir { continue; }
    let name = entry.file_name().to_string_lossy().to_string();
    if name.starts_with('.') || name == "archive" { continue; }
    let rel = if prefix.is_empty() {
      name.clone()
    } else {
      format!("{}/{}", prefix, name)
    };
    if entry.path().join("src").join("pkg.json").is_file() {
      out.push(rel.clone());
    }
    Box::pin(collect_src_projects(&entry.path(), &rel, out)).await;
  }
}

async fn list_src_packages() -> ApiResult<Json<Vec<SrcPkgInfo>>> {
  let mut projects = Vec::new();
  collect_src_projects(Path::new(REPO_DIR), "", &mut projects).await;
  projects.sort();
  projects.dedup();

  let mut out = Vec::new();
  for name in projects {
    let pkg_dir = PathBuf::from(REPO_DIR).join(&name);
    let src_dir = pkg_dir.join("src");
    let Ok(src_manifest) = read_manifest(&src_dir).await else {
      continue; // no usable src/pkg.json
    };
    let current = read_manifest(&pkg_dir).await.ok();
    let newer = match &current {
      Some(c) => version_newer(&src_manifest.version, &c.version),
      None => true,
    };
    let files = src_files(&src_dir).await.into_iter().map(|(n, _)| n).collect();
    out.push(SrcPkgInfo {
      name,
      current: current.map(|c| version_string(&c.version)),
      src: version_string(&src_manifest.version),
      newer,
      files,
    });
  }
  out.sort_by(|a, b| a.name.cmp(&b.name));
  Ok(Json(out))
}

async fn install_package(
  name: &str,
  files: &[(String, Vec<u8>)],
  new_manifest: &PkgManifest,
) -> ApiResult<()> {
  let pkg_dir = PathBuf::from(REPO_DIR).join(name);
  // a dir with only src and no pkg.json is still a new package
  if pkg_dir.join("pkg.json").exists() {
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
  for (filename, bytes) in files {
    fs::write(pkg_dir.join(filename), bytes)
      .await
      .map_err(internal)?;
    // keep src a copy of the current files, pkg.json included
    fs::write(src_dir.join(filename), bytes)
      .await
      .map_err(internal)?;
  }
  prune_archive(&pkg_dir).await?;
  register_in_pkglist(name).await?;
  Ok(())
}

async fn upload_src(Json(body): Json<SrcUpload>) -> ApiResult<String> {
  if !valid_project_path(&body.name) {
    return Err(bad_request("invalid package path"));
  }
  let pkg_dir = PathBuf::from(REPO_DIR).join(&body.name);
  let files = src_files(&pkg_dir.join("src")).await;
  let manifest_bytes = files
    .iter()
    .find(|(n, _)| n == "pkg.json")
    .map(|(_, bytes)| bytes)
    .ok_or_else(|| bad_request("src/pkg.json is required"))?;
  let manifest: PkgManifest = serde_json::from_slice(manifest_bytes).map_err(bad_request)?;

  if let Ok(current) = read_manifest(&pkg_dir).await {
    if !version_newer(&manifest.version, &current.version) {
      return Err((
        StatusCode::CONFLICT,
        format!(
          "src version {} is not newer than current {}",
          version_string(&manifest.version),
          version_string(&current.version)
        ),
      ));
    }
  }

  install_package(&body.name, &files, &manifest).await?;
  Ok(format!(
    "Uploaded {} {}",
    body.name,
    version_string(&manifest.version)
  ))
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

  install_package(&name, &files, &new_manifest).await?;
  Ok(format!(
    "Uploaded {} {}",
    name,
    version_string(&new_manifest.version)
  ))
}


async fn init_repo_by_name(name: &str) -> ApiResult<String> {
  if !valid_package_name(name) {
    return Err(bad_request("invalid package name"));
  }
  let pkg_dir = PathBuf::from(REPO_DIR).join(name);
  if pkg_dir.exists() {
    return Err((StatusCode::CONFLICT, format!("repo {} already exists", name)));
  }
  let src_dir = pkg_dir.join("src");
  fs::create_dir_all(&src_dir).await.map_err(internal)?;

  let app_js = format!(
    "const {{ console: {{ log }} }} = mbshBridge;\nlog(\"hello from {}\");\n",
    name
  );
  let pkg_json = serde_json::json!({
    "name": name,
    "version": [0, 1, 0],
    "bundledFiles": [
      {
        "src": "./app.js",
        "name": format!("{}.js", name),
        "destination": "/bin/"
      }
    ]
  });
  let pkg_text = serde_json::to_string_pretty(&pkg_json).map_err(internal)?;

  fs::write(src_dir.join("app.js"), app_js)
    .await
    .map_err(internal)?;
  fs::write(src_dir.join("pkg.json"), pkg_text)
    .await
    .map_err(internal)?;

  Ok(format!("Initialized {}", name))
}

async fn init_repo_path(AxumPath(name): AxumPath<String>) -> ApiResult<String> {
  init_repo_by_name(&name).await
}

async fn init_repo(req: Request<Body>) -> ApiResult<String> {
  // allow the name to come from the query string
  let mut name = String::new();
  if let Some(q) = req.uri().query() {
    for pair in q.split('&') {
      let mut kv = pair.splitn(2, '=');
      let key = kv.next().unwrap_or("");
      let val = kv.next().unwrap_or("");
      if matches!(key, "name" | "repo" | "package" | "repo_name" | "packageName") {
        // basic percent-decode
        let decoded = percent_decode(val);
        if !decoded.is_empty() {
          name = decoded;
          break;
        }
      }
    }
  }

  let bytes = axum::body::to_bytes(req.into_body(), 1024 * 1024)
    .await
    .map_err(bad_request)?;

  if name.is_empty() && !bytes.is_empty() {
    // try json first
    if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&bytes) {
      for key in ["name", "repo", "package", "repo_name", "packageName"] {
        if let Some(s) = v.get(key).and_then(|x| x.as_str()) {
          if !s.is_empty() {
            name = s.to_string();
            break;
          }
        }
      }
    }
    // fall back to urlencoded form data
    if name.is_empty() {
      let text = String::from_utf8_lossy(&bytes);
      for pair in text.split('&') {
        let mut kv = pair.splitn(2, '=');
        let key = kv.next().unwrap_or("");
        let val = kv.next().unwrap_or("");
        if matches!(key, "name" | "repo" | "package" | "repo_name" | "packageName") {
          let decoded = percent_decode(val);
          if !decoded.is_empty() {
            name = decoded;
            break;
          }
        }
      }
    }
  }

  if name.is_empty() {
    return Err(bad_request("missing package name"));
  }
  init_repo_by_name(&name).await
}

fn percent_decode(input: &str) -> String {
  let mut out = String::with_capacity(input.len());
  let bytes = input.as_bytes();
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' && i + 2 < bytes.len() {
      let hi = bytes[i + 1] as char;
      let lo = bytes[i + 2] as char;
      if let (Some(h), Some(l)) = (hi.to_digit(16), lo.to_digit(16)) {
        out.push((h * 16 + l) as u8 as char);
        i += 3;
        continue;
      }
    }
    if bytes[i] == b'+' {
      out.push(' ');
    } else {
      out.push(bytes[i] as char);
    }
    i += 1;
  }
  out
}

// use tower_http::{cors::CorsLayer, services::ServeDir};

#[tokio::main]
async fn main() {
  let site = ServeDir::new("static").fallback(ServeDir::new(REPO_DIR));

  let app = Router::new()
    .route("/api/packages", get(list_packages))
    .route("/api/packages/upload", post(upload_package))
    .route("/api/packages/src", get(list_src_packages))
    .route("/api/packages/src/upload", post(upload_src))
    .route("/api/packages/init", get(init_repo).post(init_repo))
    .route("/api/packages/new", get(init_repo).post(init_repo))
    .route("/api/packages/create", get(init_repo).post(init_repo))
    .route("/api/packages/init/{name}", post(init_repo_path))
    .route("/api/repos/init", get(init_repo).post(init_repo))
    .route("/api/repos/new", get(init_repo).post(init_repo))
    .route("/api/repos/create", get(init_repo).post(init_repo))
    .route("/api/repos/init/{name}", post(init_repo_path))
    .route("/api/repo/init", get(init_repo).post(init_repo))
    .route("/api/repo/new", get(init_repo).post(init_repo))
    .route("/api/repo/init/{name}", post(init_repo_path))
    .route("/api/init", get(init_repo).post(init_repo))
    .route("/api/init-repo", get(init_repo).post(init_repo))
    .route("/api/init/{name}", post(init_repo_path))
    .route("/api/package/init", get(init_repo).post(init_repo))
    .route("/api/package/new", get(init_repo).post(init_repo))
    .route("/api/package/init/{name}", post(init_repo_path))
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