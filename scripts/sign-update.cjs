// Run only on the release owner's Windows account. Never transfer the private
// key via command-line arguments, source files or the release directory.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const pub = path.join(root, "installer", "update.pub");
const folder = path.join(process.env.LOCALAPPDATA, "BranchlineRelease");
const keyFile = path.join(folder, "update-key.dpapi");
function protect(bytes, mode) {
  const code =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::" +
    mode +
    "($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))";
  return Buffer.from(
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", code],
      { input: bytes.toString("base64"), windowsHide: true, encoding: "ascii" },
    ),
    "base64",
  );
}
if (process.argv[2] === "init") {
  if (fs.existsSync(pub) || fs.existsSync(keyFile))
    throw Error("A signing identity already exists. Do not overwrite it.");
  const pair = crypto.generateKeyPairSync("ed25519");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(
    keyFile,
    protect(
      pair.privateKey.export({ type: "pkcs8", format: "der" }),
      "Protect",
    ),
    { flag: "wx" },
  );
  fs.writeFileSync(pub, pair.publicKey.export({ format: "jwk" }).x + "\n", {
    flag: "wx",
  });
} else {
  const version = fs
    .readFileSync(path.join(root, "Cargo.toml"), "utf8")
    .match(/^version = "(\d+\.\d+\.\d+)"$/m)[1];
  const file = "Branchline-" + version + "-x64-Setup.exe";
  const dir = path.join(root, "dist");
  const hash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(dir, file)))
    .digest("hex");
  const notes = fs
    .readFileSync(path.join(root, "installer", "release-notes.txt"), "utf8")
    .trim();
  const payload = JSON.stringify({ version, notes, sha256: hash });
  const key = crypto.createPrivateKey({
    key: protect(fs.readFileSync(keyFile), "Unprotect"),
    type: "pkcs8",
    format: "der",
  });
  if (
    crypto.createPublicKey(key).export({ format: "jwk" }).x !==
    fs.readFileSync(pub, "utf8").trim()
  )
    throw Error("Signing identity mismatch");
  const signature = crypto
    .sign(null, Buffer.from(payload), key)
    .toString("base64");
  fs.writeFileSync(
    path.join(dir, "branchline-update.json"),
    JSON.stringify({ payload, signature }) + "\n",
  );
  fs.writeFileSync(path.join(dir, file + ".sha256"), hash + "  " + file + "\n");
}
