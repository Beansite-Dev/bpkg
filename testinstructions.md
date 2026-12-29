1. Shut off Dev Servers for experimental (:5173) and bpkg (:3000)
2. Change Version number in /bpkg/repo/pkgname/src/pkg.json
3. In `/bpkg` run `cargo build && cargo run`
4. Open [localhost:3000](localhost:3000) 
5. Reload without cache (Ctrl + Shift + R)
6. Press "Upload Src" in the bpkg server (:3000)
7. Open mb-test Dev Server
8. In mb-test VFS, open `/.config/bpkg/sources.json`, make sure it only contains only `["http://127.0.0.1:3000/pkglist.json"]`
9. In mb-shell, if the package is already installed, run `bpkg update`. Otherwise, run `bpkg install <pkg>`
10. Test  :)