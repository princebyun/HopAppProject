fn main() {
    println!("cargo:rerun-if-changed=../../studio-host/dist");
    tauri_build::build();
}
