"use strict";
const windowsSetup = /Windows NT/i.test(navigator.userAgent);
let appVersion = "",
  availableUpdate,
  checkingUpdate,
  installingUpdate = false;
async function checkUpdate(manual = false) {
  const output = $("updateStatus");
  if (manual && output) output.textContent = "Checking GitHub…";
  try {
    const result = await (checkingUpdate ??= raw("checkUpdate"));
    availableUpdate = result.version ? result : null;
    if (manual && output?.isConnected) renderUpdateSettings();
    if (!manual && availableUpdate) {
      if (!$("panel").open && !$("ask").open && screen === "picker")
        showUpdate();
      else
        toast(
          "Branchline " +
            result.version +
            " is available in Workspace settings.",
        );
    }
  } catch (e) {
    if (manual && output?.isConnected)
      output.textContent = "Could not check for updates. " + String(e);
  } finally {
    checkingUpdate = null;
  }
}
function renderUpdateSettings() {
  $("updateStatus").innerHTML = availableUpdate
    ? updateNotes()
    : "You’re up to date.";
}
function updateNotes() {
  return (
    "<h4>Branchline " +
    esc(availableUpdate.version) +
    ' is available</h4><p style="white-space:pre-wrap">' +
    esc(availableUpdate.notes) +
    '</p><small>Branchline will close, install for this Windows user and reopen. Portable copies stay in their original folder.</small><div class="cluster">' +
    btn("laterUpdate", "Remind me later") +
    primary("installUpdate", "Update now") +
    "</div>"
  );
}
function showUpdate() {
  modal("Software update", updateNotes());
}
actions.laterUpdate = () => {
  localStorage.updateAfter = String(Date.now() + 86400000);
  closePanel();
};
actions.checkUpdate = () => checkUpdate(true);
actions.installUpdate = async () => {
  if (!availableUpdate || installingUpdate) return;
  if (dirty || busy || term)
    throw Error(
      "Save your draft and finish any running operations or terminal sessions first.",
    );
  if (
    $("workspace") &&
    (val("workspace") !== (localStorage.workspace || "My workspace") ||
      val("theme") !== document.documentElement.dataset.theme ||
      val("mode") !== (db.mode || "hybrid") ||
      $("low").checked !== !!db.low ||
      $("autoUpdates").checked !== (localStorage.autoUpdates !== "off"))
  )
    throw Error("Save or cancel your settings changes before updating.");
  installingUpdate = true;
  modal(
    "Updating Branchline",
    info("Downloading and verifying the installer…"),
  );
  $("panel").querySelector('[data-act="close"]').disabled = true;
  const prevent = (e) => e.preventDefault();
  $("panel").addEventListener("cancel", prevent);
  try {
    await raw("installUpdate", { version: availableUpdate.version });
  } catch (e) {
    modal("Update failed", info(String(e)) + btn("close", "Close"));
  } finally {
    $("panel").removeEventListener("cancel", prevent);
    installingUpdate = false;
  }
};
async function startUpdates() {
  appVersion = await raw("version");
  if (
    !windowsSetup ||
    !window.__TAURI__ ||
    localStorage.autoUpdates === "off" ||
    Number(localStorage.updateAfter) > Date.now()
  )
    return;
  await checkUpdate();
}
