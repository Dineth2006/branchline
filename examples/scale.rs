use branchline::git;
use std::{
    fs,
    io::{BufWriter, Write},
    process::{Command, Stdio},
    time::Instant,
};
fn main() -> anyhow::Result<()> {
    let t = tempfile::tempdir()?;
    let p = t.path();
    git::run(p, &["init", "-b", "main"], &[], true, 1024)?.checked()?;
    for (start, end) in [(0, 100000), (100000, 1000000)] {
        let mut c = Command::new("git")
            .current_dir(p)
            .args(["fast-import", "--quiet"])
            .stdin(Stdio::piped())
            .spawn()?;
        let mut w = BufWriter::new(c.stdin.take().unwrap());
        for n in start..end {
            writeln!(
                w,
                "commit refs/heads/main\ncommitter Test <t@example.invalid> {} +0000\ndata 6\nsample",
                1500000000 + n
            )?;
            if n == start && start > 0 {
                writeln!(w, "from refs/heads/main^0")?
            }
            writeln!(w)?;
        }
        drop(w);
        assert!(c.wait()?.success());
        assert_eq!(
            git::git(p, &["rev-list", "--count", "main"])?,
            end.to_string()
        );
        if start > 0 {
            let mut tx = String::new();
            for n in 0..1000 {
                tx += &format!("create refs/heads/topic/{n} main~{n}\n");
            }
            git::run(p, &["update-ref", "--stdin"], tx.as_bytes(), true, 4096)?.checked()?;
            for i in 0..5000 {
                fs::write(p.join(format!("dirty-{i}")), "demo")?
            }
        }
        for indexed in [false, true] {
            if indexed {
                let t = Instant::now();
                git::run(
                    p,
                    &["commit-graph", "write", "--reachable"],
                    &[],
                    true,
                    1024,
                )?
                .checked()?;
                println!("index build {:?}", t.elapsed());
            }
            for low in [false, true] {
                let now = Instant::now();
                let r = git::graph(p, &serde_json::json!({"limit":if low{100}else{250}}))?;
                let graph = now.elapsed();
                let s = Instant::now();
                let status = git::status(p, low)?;
                println!(
                    "indexed={indexed} commits={end} low={low} graph={graph:?} rows={} payload={} status={:?} changes={}",
                    r["rows"].as_array().unwrap().len(),
                    r.to_string().len(),
                    s.elapsed(),
                    status["changes"].as_array().unwrap().len()
                );
            }
        }
    }
    Ok(())
}
