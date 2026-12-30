fn main() {
    #[cfg(feature = "desktop")]
    {
        std::fs::create_dir_all("ui/assets").unwrap();
        println!("cargo:rerun-if-changed=ui");
        let mut symbols = String::from("window.lucidePaths={");
        for name in "folder folder-open circle-help plus x search arrow-right arrow-left refresh-cw activity git-branch git-merge git-commit-horizontal git-pull-request clock-3 list-filter minus maximize check chevron-down chevron-right ellipsis file-text square-terminal panels-top-left command settings copy trash-2 download upload menu list calendar-days sun moon save pencil cloud alert-circle circle-check circle-dot monitor external-link arrow-up-down zoom-in git-fork unfold-horizontal rotate-ccw history".split_whitespace() {
            let src=format!("node_modules/lucide-static/icons/{name}.svg");
            println!("cargo:rerun-if-changed={src}");
            let svg=std::fs::read_to_string(&src).unwrap_or_else(|_|panic!("Missing {src}"));
            let paths=svg.split_once("<svg").unwrap().1.split_once('>').unwrap().1.split_once("</svg>").unwrap().0;
            symbols.push_str(&format!("{name:?}:{paths:?},"));
        }
        symbols.push_str("};");
        std::fs::write("ui/assets/icons.js", symbols).unwrap();
        for (name, src) in [
            ("xterm.js", "lib/xterm.js"),
            ("xterm.css", "css/xterm.css"),
            ("xterm.LICENSE", "LICENSE"),
        ] {
            let from = format!("node_modules/@xterm/xterm/{src}");
            println!("cargo:rerun-if-changed={from}");
            std::fs::copy(from, format!("ui/{name}")).expect("Run npm ci first");
        }
        for (name, src) in [
            (
                "inter.woff2",
                "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
            ),
            (
                "mono.woff2",
                "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2",
            ),
            ("inter.LICENSE", "@fontsource-variable/inter/LICENSE"),
            ("mono.LICENSE", "@fontsource/ibm-plex-mono/LICENSE"),
            ("lucide.LICENSE", "lucide-static/LICENSE"),
        ] {
            std::fs::copy(format!("node_modules/{src}"), format!("ui/assets/{name}"))
                .expect("Run npm ci first");
        }
        tauri_build::build()
    }
}
