use serde_json::{Value, json};
// Some commands have no parseable -h output. Never run an extension to discover its interface.
pub fn supplement(cmd: &str, mut form: Value) -> Value {
    let (actions, flags, fields, help) = match cmd {
        "citool" => ("", "--amend --nocommit", "", "Open Git GUI's commit tool."),
        "credential-wincred" => (
            "get store erase",
            "",
            "",
            "Windows credential protocol helper. Output may contain secrets.",
        ),
        "credential" => (
            "fill approve reject capability",
            "",
            "",
            "Credential protocol helper. Use native interactive input. Output may contain secrets.",
        ),
        "daemon" => (
            "",
            "--verbose --strict-paths --reuseaddr",
            "Directory",
            "Network service. Review exposure before starting.",
        ),
        "difftool--helper" => (
            "",
            "",
            "Path",
            "Internal helper. Normally invoked by git difftool.",
        ),
        "filter-branch" => (
            "",
            "--prune-empty",
            "Revision range",
            "Rewrites history. Back up the original refs first.",
        ),
        "get-tar-commit-id" => ("", "", "", "Read a Git tar archive from standard input."),
        "gui" => (
            "blame browser citool version",
            "",
            "Revision|Path",
            "Launch Git GUI.",
        ),
        "gui--askpass" | "gui--askyesno" | "askpass" | "askyesno" => {
            ("", "", "Prompt", "Interactive prompt helper.")
        }
        "gui.tcl" => ("", "", "GUI action", "Internal Git GUI launcher."),
        "http-backend" => (
            "",
            "",
            "",
            "CGI helper requiring a configured server environment.",
        ),
        "http-fetch" => (
            "",
            "-a -v",
            "Object ID|Repository URL",
            "Low-level HTTP transfer.",
        ),
        "http-push" => (
            "",
            "--all --dry-run --verbose",
            "URL|Refspec",
            "HTTP push helper.",
        ),
        "imap-send" => (
            "",
            "--list --curl --no-curl",
            "",
            "Reads messages from standard input. Requires IMAP configuration.",
        ),
        "maintenance" => (
            "run start stop register unregister is-needed",
            "--quiet",
            "",
            "Manage scheduled maintenance or run a task.",
        ),
        "merge-index" => (
            "",
            "-o -q",
            "Merge program|File or -a",
            "Run a merge program for unmerged entries.",
        ),
        "merge-octopus"
        | "merge-ours"
        | "merge-recursive"
        | "merge-recursive-ours"
        | "merge-recursive-theirs"
        | "merge-resolve"
        | "merge-subtree" => (
            "",
            "",
            "Base|Separator --|Head|Remote head",
            "Low-level merge strategy. Prefer git merge with a selected strategy.",
        ),
        "merge-one-file" => (
            "",
            "",
            "Base object|Our object|Their object|Path|Base mode|Our mode|Their mode",
            "Internal file merge driver.",
        ),
        "mergetool" => (
            "",
            "--prompt --no-prompt --tool-help",
            "Path",
            "Launch the configured conflict resolution tool.",
        ),
        "quiltimport" => (
            "",
            "--dry-run --keep-non-patch",
            "Patches option",
            "Import a quilt patch series.",
        ),
        "remote-ext" | "remote-fd" | "remote-ftp" | "remote-ftps" | "remote-http"
        | "remote-https" => (
            "",
            "",
            "Remote name|Remote address",
            "Transport protocol helper. Normally invoked by fetch or push.",
        ),
        "request-pull" => (
            "",
            "-p",
            "Starting revision|Public URL|Ending revision",
            "Generate a pull request summary.",
        ),
        "send-email" => (
            "",
            "--dry-run --annotate --compose",
            "Patch path or revision",
            "Review recipients before sending.",
        ),
        "sh-i18n--envsubst" => ("", "--variables", "Format", "Internal translation helper."),
        "sparse-checkout" => (
            "init list set add reapply disable check-rules clean",
            "--cone --no-cone --sparse-index",
            "Directory or pattern",
            "Configure sparse paths.",
        ),
        "submodule" => (
            "add status init deinit update set-branch set-url summary foreach sync absorbgitdirs",
            "--recursive --init --cached",
            "Repository or path|Destination",
            "Manage nested repositories.",
        ),
        "submodule--helper" => ("", "", "Helper action|Path", "Internal submodule utility."),
        "subtree" => (
            "add merge split pull push",
            "--squash",
            "Prefix option|Repository|Revision",
            "Manage a subtree.",
        ),
        "unpack-file" => ("", "", "Blob ID", "Extract a blob to a temporary file."),
        "update" => ("", "", "Update target", "Installed update helper."),
        "upload-archive" | "upload-archive--writer" => {
            ("", "", "Repository directory", "Archive protocol helper.")
        }
        "var" => ("", "-l", "Variable name", "Read a Git logical variable."),
        "web--browse" => ("", "", "URL or file", "Open the configured browser."),
        "credential-helper-selector" => ("", "", "Helper", "Select the credential helper."),
        "credential-manager" => (
            "get store erase configure unconfigure diagnose version",
            "",
            "",
            "Manage Git Credential Manager.",
        ),
        "lfs" => (
            "install uninstall env track untrack ls-files status fetch pull push prune migrate version",
            "",
            "Pattern or remote|Ref",
            "Git Large File Storage.",
        ),
        "update-git-for-windows" => (
            "",
            "--help",
            "",
            "Inspect or launch the installed Git updater.",
        ),
        _ => return form,
    };
    form["guide"] = json!(help);
    form["fields"] = json!(
        fields
            .split('|')
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
    );
    if !actions.is_empty() {
        form["subcommands"] = json!(actions.split_whitespace().collect::<Vec<_>>())
    }
    if form["options"].as_array().is_some_and(Vec::is_empty) {
        form["options"] = json!(
            flags
                .split_whitespace()
                .map(|f| json!({"flag":f,"label":f}))
                .collect::<Vec<_>>()
        )
    }
    form
}
