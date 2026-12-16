use std::path::PathBuf;

fn main() {
  let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
  let scss = root.join("static/style.scss");
  println!("cargo:rerun-if-changed=static/style.scss");
  let css = grass::from_path(&scss, &grass::Options::default()).expect("compile style.scss");
  std::fs::write(root.join("static/style.css"), css).expect("write style.css");
}
