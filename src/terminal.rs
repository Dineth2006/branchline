use anyhow::{Context, Result, ensure};
use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde_json::{Value as V, json};
use std::{
    collections::VecDeque,
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex},
};
pub struct Terminal {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    writer: Box<dyn Write + Send>,
    buf: Arc<Mutex<VecDeque<u8>>>,
}
impl Drop for Terminal {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}
fn size(q: &V) -> PtySize {
    PtySize {
        rows: q["rows"].as_u64().unwrap_or(22).clamp(4, 200) as u16,
        cols: q["cols"].as_u64().unwrap_or(100).clamp(20, 400) as u16,
        pixel_width: 0,
        pixel_height: 0,
    }
}
impl Terminal {
    pub fn start(path: &Path, q: &V) -> Result<Self> {
        let pair = native_pty_system().openpty(size(q))?;
        let mut command = if let Some(args) = q["args"].as_array() {
            let mut c = CommandBuilder::new("git");
            for arg in args {
                c.arg(arg.as_str().context("Invalid argument")?)
            }
            c
        } else {
            CommandBuilder::new_default_prog()
        };
        command.cwd(path);
        command.env_remove("GH_TOKEN");
        command.env_remove("GITHUB_TOKEN");
        let child = pair.slave.spawn_command(command)?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader()?;
        let writer = pair.master.take_writer()?;
        let buf = Arc::new(Mutex::new(VecDeque::new()));
        let queue = buf.clone();
        std::thread::spawn(move || {
            let mut bytes = [0; 8192];
            while let Ok(n) = reader.read(&mut bytes) {
                if n == 0 {
                    break;
                }
                let mut q = queue.lock().unwrap();
                q.extend(&bytes[..n]);
                let overflow = q.len().saturating_sub(1024 * 1024);
                q.drain(..overflow);
            }
        });
        Ok(Self {
            master: pair.master,
            child,
            writer,
            buf,
        })
    }
    pub fn io(&mut self, q: &V) -> Result<V> {
        if let Some(data) = q["input"].as_str() {
            ensure!(data.len() <= 65536, "Input too large");
            self.writer.write_all(data.as_bytes())?;
            self.writer.flush()?
        }
        if q["cols"].is_number() {
            self.master.resize(size(q))?
        }
        let mut q = self.buf.lock().unwrap();
        let n = q.len().min(32768);
        let bytes: Vec<_> = q.drain(..n).collect();
        Ok(json!({"bytes":bytes,"exit":self.child.try_wait()?.map(|s|s.exit_code())}))
    }
}
