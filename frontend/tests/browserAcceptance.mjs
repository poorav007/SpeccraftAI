// Dependency-free browser acceptance checks against local Vite + backend.
// Start an isolated Chromium/Edge profile with --remote-debugging-port=9222.
// Run from the repository root: node frontend/tests/browserAcceptance.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";

const debugPort = Number(process.env.SPECCRAFT_BROWSER_PORT || 9222);
const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener("open", resolve, { once: true }));
let sequence = 0;
let acceptDialog = true;
let healthUnavailable = false;
let holdParse = false;
let heldRequest;
const pending = new Map();
const errors = [];
const results = [];
const downloads = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  pending.set(++sequence, { resolve, reject });
  ws.send(JSON.stringify({ id: sequence, method, params }));
});
ws.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const task = pending.get(message.id);
    pending.delete(message.id);
    message.error ? task.reject(new Error(JSON.stringify(message.error))) : task.resolve(message.result);
  }
  if (message.method === "Browser.downloadWillBegin") downloads.set(message.params.guid, { name: message.params.suggestedFilename });
  if (message.method === "Browser.downloadProgress") Object.assign(downloads.get(message.params.guid) || {}, { state: message.params.state });
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  if (message.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: acceptDialog });
  if (message.method === "Fetch.requestPaused") {
    const { requestId, request } = message.params;
    if (healthUnavailable && request.url.endsWith("/health")) {
      void send("Fetch.fulfillRequest", { requestId, responseCode: 503, responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "http://127.0.0.1:5173" }], body: btoa("Test fixture: backend unavailable") });
    } else if (holdParse && request.url.includes("/parse/")) heldRequest = requestId;
    else void send("Fetch.continueRequest", { requestId });
  }
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function until(expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${expression}`);
}
const click = text => evaluate(`(() => {
  const b=[...document.querySelectorAll('button')].find(b=>(b.innerText.trim()===${JSON.stringify(text)} || [...b.querySelectorAll('.sc-nav-label')].some(l=>l.textContent===${JSON.stringify(text)})) && b.getClientRects().length);
  if(!b || b.disabled) throw Error('Unavailable button: '+${JSON.stringify(text)});
  b.click();
})()`);
const edit = (selector, value) => evaluate(`(() => {
  const el=document.querySelector(${JSON.stringify(selector)});
  if(!el) throw Error('Missing input: '+${JSON.stringify(selector)});
  if(el.__cmView) {
    const view = el.__cmView;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(value)} } });
    return;
  }
  const prototype=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype,'value').set.call(el,${JSON.stringify(value)});
  el.dispatchEvent(new Event('input',{bubbles:true}));
})()`);
const readEditor = selector => evaluate(`(() => {
  const el=document.querySelector(${JSON.stringify(selector)});
  if(!el) throw Error('Missing editor: '+${JSON.stringify(selector)});
  return el.__cmView ? el.__cmView.state.doc.toString() : el.value;
})()`);
const state = () => evaluate("JSON.parse(localStorage.getItem('speccraft'))");
const valid = () => until("JSON.parse(localStorage.getItem('speccraft'))?.draft?.status==='valid'");
const pass = name => { results.push(name); console.log(`PASS ${name}`); };
async function navigate() {
  await send("Page.navigate", { url: "http://127.0.0.1:5173" });
  await until("!!document.querySelector('#github-repo-input')");
}

try {
  await send("Page.enable");
  await send("Runtime.enable");
  const downloadDir = path.resolve("tmp/browser-downloads");
  await fs.mkdir(downloadDir, { recursive: true });
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloadDir, eventsEnabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate();
  await evaluate("localStorage.clear();sessionStorage.clear()");
  await navigate();
  await until("document.body.innerText.includes('Cloud API Connected')");
  // Close the initially open desktop assistant while testing the editor.
  await evaluate("document.querySelector('[aria-label=\"Dismiss AI Assistant\"]')?.click()");
  await click("Direct Code Editor");
  const codeSelector = await evaluate("'#'+[...document.querySelectorAll('textarea')].find(t=>t.id!=='ai-copilot-input').id");
  const source = await evaluate(`document.querySelector(${JSON.stringify(codeSelector)}).value`);
  await click("Run AST Extraction");
  await until("JSON.parse(localStorage.getItem('speccraft')||'{}').endpoints?.length===3");
  await click("Specification");
  await click("Regenerate from source");
  await valid();
  pass("sample snippet import and real backend generation");
  let spec = (await state()).specs["parsed-preview"];
  spec.info.description = "Browser acceptance: authored description";
  spec["x-browser-fixture"] = { enabled: true, example: "preserved" };
  await edit("#spec-split-editor", JSON.stringify(spec, null, 2));
  await valid();
  await click("YAML");
  await until("JSON.parse(localStorage.getItem('speccraft')).draft.format==='yaml'");
  await valid();
  await edit("#spec-split-editor", (await state()).draft.text.replace("authored description", "YAML description"));
  await valid();
  await click("JSON");
  await until("JSON.parse(localStorage.getItem('speccraft')).draft.format==='json'");
  await valid();
  spec = (await state()).specs["parsed-preview"];
  assert.equal(spec.info.description, "Browser acceptance: YAML description");
  assert.deepEqual(spec["x-browser-fixture"], { enabled: true, example: "preserved" });
  pass("JSON/YAML round-trip and YAML edits preserve authored structure");

  await edit("#spec-split-editor", "{invalid browser draft");
  await until("JSON.parse(localStorage.getItem('speccraft')).draft.status==='invalid'");
  await until("!!document.querySelector('.scalar-api-reference')", 30000);
  assert.equal(await evaluate("[...document.querySelectorAll('button,a')].some(b=>b.innerText.includes('Download OpenAPI Document'))"), false);
  assert.equal((await state()).specs["parsed-preview"].info.description, spec.info.description);
  await click("Export & Share");
  assert.equal(await evaluate("document.body.innerText.includes('Exports blocked')"), true);
  await navigate();
  await click("Specification");
  assert.equal(await readEditor("#spec-split-editor"), "{invalid browser draft");
  assert.ok(Object.keys((await state()).parseMetadata.schemas).length);
  pass("invalid draft blocks editor, embedded preview and Export Center downloads; refresh retains draft and schemas");
  await edit("#spec-split-editor", JSON.stringify(spec, null, 2));
  await valid();
  await click("Change Review");
  assert.equal(await evaluate("document.querySelector('#diff-s1-input').value"), "");
  await click("Load Shop API Preset (v1 vs v2)");
  await until("!!JSON.parse(localStorage.getItem('speccraft')).diff?.report");
  const diff = (await state()).diff;
  await evaluate("document.querySelector('[aria-label=\"Open AI Assistant\"]').click()");
  await click("Explain breaking changes");
  await until("document.querySelector('.sc-right-ai-sidebar').innerText.includes('breaking change(s)')");
  await evaluate("document.querySelector('[aria-label=\"Dismiss AI Assistant\"]').click()");
  pass("AI Assistant receives the completed comparison");

  await click("Explain");
  await until("document.body.innerText.includes('Impact Explanation')");
  await click("Generate AI Release Summary & Review Cards");
  await until("!!document.querySelector('#sc-release-notes-draft')");
  assert.equal(await evaluate("document.body.innerText.includes('GitHub PR / Branch Review (Read-Only)')"), true);
  pass("Change Review generates per-change impact explanations, editable release notes, and exposes read-only PR review");
  await click("Specification");
  await delay(1000);
  assert.deepEqual((await state()).diff, diff);
  await click("Change Review");
  assert.equal(await evaluate("document.querySelector('#diff-s2-input').value"), diff.targetText);
  pass("completed comparison survives unchanged editor visits and navigation");
  await click("Specification");
  await edit("#spec-split-editor", JSON.stringify({ ...spec, "x-edit": true }, null, 2));
  await valid();
  assert.equal((await state()).diff, null);
  pass("editing the specification invalidates previous comparison");

  // Phase 2 checks: API Explorer selection/filter persistence, CodeMirror theme/search/undo, collapsible nav & split resizer
  await click("API Explorer");
  await until("document.body.innerText.includes('API Explorer')");
  await edit("#explorer-search-input", "items/{item_id}");
  await evaluate("[...document.querySelectorAll('[role=\"tab\"]')].find(b=>b.innerText.startsWith('Parameters'))?.click()");
  await click("Specification");
  await click("API Explorer");
  assert.equal(await evaluate("document.querySelector('#explorer-search-input').value"), "items/{item_id}");
  assert.equal(await evaluate("document.querySelector('[role=\"tab\"][aria-selected=\"true\"]').innerText.includes('Parameters')"), true);
  await evaluate("document.querySelector('[aria-label=\"Clear search\"]')?.click()");
  assert.equal(await evaluate("document.body.innerText.includes('Copilot')"), false);
  assert.equal(await evaluate("document.body.innerText.includes('Documentation Quality')"), true);
  assert.equal(await evaluate("document.body.innerText.includes('applicable checks')"), true);
  await click("Source & AST");
  await until("document.body.innerText.includes('Source Location:')");
  assert.equal(await evaluate("document.body.innerText.includes('Local / Inline Source')"), true);
  assert.equal(await evaluate("document.body.innerText.includes('Extracted Source Excerpt')"), true);
  await click("Verify Contract");
  await until("document.body.innerText.includes('Live Contract Verification')");
  assert.equal(await evaluate("document.body.innerText.includes('Send Test Request')"), true);
  await click("Dependency Graph");
  await until("!!document.querySelector('[aria-label=\"API dependency graph canvas\"]')");
  await click("Accessible List");
  await until("document.body.innerText.includes('Accessible Dependency Relationships')");
  await click("Inspector");
  pass("API Explorer preserves state, renders Quality, Provenance, Runtime Verifier, and React Flow Dependency Graph");

  await evaluate("document.querySelector('[aria-label=\"Open AI Assistant\"]').click()");
  await click("What's shared");
  await until("document.querySelector('.sc-right-ai-sidebar').innerText.includes('Bounded context:')");
  const revBeforePatch = Number((await state()).project.specRevision || 1);
  await edit("#ai-copilot-input", "Suggest a documentation patch with summary and description");
  await evaluate("document.querySelector('[aria-label=\"Send prompt\"]').click()");
  await until("document.querySelector('.sc-right-ai-sidebar').innerText.includes('Reviewable Spec Patch')");
  await evaluate("[...document.querySelectorAll('.sc-right-ai-sidebar button')].find(b=>b.innerText.includes('Accept Selected')).click()");
  await until(`Number(JSON.parse(localStorage.getItem('speccraft')).project.specRevision || 1) > ${revBeforePatch}`);
  await evaluate("[...document.querySelectorAll('.sc-right-ai-sidebar button')].find(b=>b.innerText.trim()==='Undo').click()");
  await until("!document.querySelector('.sc-right-ai-sidebar').innerText.includes('AI edit(s)')");
  await evaluate("document.querySelector('[aria-label=\"Dismiss AI Assistant\"]').click()");
  pass("AI Assistant real query, What's shared disclosure, reviewable patch approval, and undo");

  await click("Specification");
  await click("Save Version");
  await until("document.body.innerText.includes('History (1)')");
  await until("JSON.parse(localStorage.getItem('speccraft')).versions?.length === 1");
  await click("Find");
  await until("!!document.querySelector('.cm-search')");
  await evaluate("[...document.querySelectorAll('[aria-label=\"Switch to light theme\"]')].find(b=>b.getClientRects().length)?.click()");
  await until("document.documentElement.dataset.theme==='light'");
  assert.ok((await readEditor("#spec-split-editor")).includes("x-edit"));
  await evaluate("[...document.querySelectorAll('[aria-label=\"Switch to dark theme\"]')].find(b=>b.getClientRects().length)?.click()");
  await until("document.documentElement.dataset.theme==='dark'");
  await evaluate("document.querySelector('[aria-label=\"Collapse navigation sidebar\"]')?.click()");
  await until("document.querySelector('.sc-app-layout').dataset.navCollapsed==='true'");
  await evaluate("document.querySelector('[aria-label=\"Expand navigation sidebar\"]')?.click()");
  await until("document.querySelector('.sc-app-layout').dataset.navCollapsed==='false'");
  await evaluate("document.querySelector('[aria-label=\"Resize editor and preview panes\"]')?.focus()");
  const splitBefore = await evaluate("Number(document.querySelector('[aria-label=\"Resize editor and preview panes\"]').getAttribute('aria-valuenow'))");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await until(`Number(document.querySelector('[aria-label="Resize editor and preview panes"]').getAttribute('aria-valuenow')) > ${splitBefore}`);
  pass("CodeMirror 6 search/theme preservation, collapsible navigation, and keyboard-resizable split panes");

  await click("API Explorer");
  await click("Edit Metadata");
  await edit("#meta-summary", "Phase 6A authored summary");
  await click("Save Metadata");
  await until("JSON.stringify(JSON.parse(localStorage.getItem('speccraft')).specs['parsed-preview']).includes('Phase 6A authored summary')");
  await click("Specification");
  assert.ok((await readEditor("#spec-split-editor")).includes("Phase 6A authored summary"));
  pass("visual metadata edits reach the canonical document and code editor");

  await click("Import");
  await click("Direct Code Editor");
  await edit(codeSelector, source + '\n@app.get("/browser-new")\ndef browser_new():\n    return {}\n');
  await click("Run AST Extraction");
  await until("JSON.parse(localStorage.getItem('speccraft')).endpoints.length===4");
  assert.equal((await state()).specs["parsed-preview"].info.description, spec.info.description);
  assert.equal(await evaluate("document.body.innerText.includes('Source changed')"), true);
  await click("Export & Share");
  await until("document.body.innerText.includes('Download outdated snapshot')");
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText==='Download JSON')"), false);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText==='Download outdated snapshot').disabled"), true);
  await navigate();
  await click("Export & Share");
  await until("document.body.innerText.includes('Download outdated snapshot')");
  await evaluate("document.querySelector('.alert-warning input[type=checkbox]').click()");
  const priorDownloads = downloads.size;
  await click("Download outdated snapshot");
  for (let i=0; i < 100 && (downloads.size === priorDownloads || [...downloads.values()].at(-1)?.state !== 'completed'); i++) await delay(100);
  const staleFile = [...downloads.values()].at(-1);
  const retained = JSON.parse(await fs.readFile(path.join(downloadDir, staleFile.name), "utf8"));
  assert.equal(retained.provenance.status, "outdated");
  assert.notEqual(retained.provenance.sourceRevision, retained.provenance.latestSourceRevision);
  assert.equal(retained.provenance.validation.is_valid, true);
  assert.ok(JSON.stringify(retained.spec).includes("Phase 6A authored summary"));
  pass("stale state survives refresh and only acknowledged revision-labeled output downloads");
  await click("Specification");
  await click("Synchronize with source");
  await until("!!JSON.parse(localStorage.getItem('speccraft')).specs['parsed-preview'].paths['/browser-new']");
  await valid();
  assert.equal((await state()).specs["parsed-preview"].info.description, spec.info.description);
  pass("same-source re-import marks stale and deliberate synchronization preserves documentation");

  await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/parse/*" }, { urlPattern: "*/api/health" }] });
  await click("Import");
  await click("Direct Code Editor");
  const importId = (await state()).project.importId;
  holdParse = true;
  await click("Run AST Extraction");
  while (!heldRequest) await delay(100);
  await click("Specification");
  holdParse = false;
  await send("Fetch.continueRequest", { requestId: heldRequest });
  await delay(1000);
  assert.equal((await state()).project.importId, importId);
  pass("late import response cannot update the project after navigation");

  await click("Export & Share");
  await delay(1000);
  for (const label of ["Download JSON", "Download YAML", "Download Postman", "Download Report", "TypeScript SDK (.ts)", "Python SDK (.py)", "Download Mock Server (.py)", "Handoff (.html)", "Download Complete Bundle (.zip)"]) {
    const before = downloads.size;
    await click(label);
    const deadline = Date.now() + 15000;
    while (downloads.size === before && Date.now() < deadline) await delay(100);
    assert.ok(downloads.size > before, `No download for ${label}`);
    const download = [...downloads.values()].at(-1);
    while (download.state !== "completed" && Date.now() < deadline) await delay(100);
    assert.equal(download.state, "completed", label);
    const artifact = await fs.readFile(path.join(downloadDir, download.name));
    assert.ok(artifact.length > 10, label);
    if (label === "Download JSON") assert.equal(JSON.parse(artifact).info.description, spec.info.description);
    if (label === "Download YAML") assert.ok(artifact.toString().includes(spec.info.description));
    if (label === "Download Postman") assert.ok(JSON.parse(artifact).item.length);
    if (label.includes("Bundle")) assert.equal(artifact.subarray(0, 2).toString(), "PK");
  }
  pass("all nine downloadable artifact types complete with real backend responses");

  const replacementSource = 'from fastapi import FastAPI\napp=FastAPI()\n@app.get("/only-b")\ndef only_b():\n    return {}\n';
  const filePath = path.resolve("tmp/browser-project-b.py");
  const zipPath = path.resolve("tmp/browser-project-c.zip");
  await fs.writeFile(filePath, replacementSource);
  execFileSync(process.platform === "win32" ? "backend/.venv/Scripts/python.exe" : "backend/.venv/bin/python", ["-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[2], 'w'); z.write(sys.argv[1], 'main.py'); z.close()", filePath, zipPath]);
  await click("Import");
  await click("Project Archive (.zip / .py / .js)");
  const root = await send("DOM.getDocument");
  let input = await send("DOM.querySelector", { nodeId: root.root.nodeId, selector: "#project-file-input" });
  await send("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [filePath] });
  acceptDialog = false;
  const originalId = (await state()).project.projectId;
  await click("Run AST Extraction");
  await until("document.body.innerText.includes('replacement cancelled')");
  assert.equal((await state()).project.projectId, originalId);
  acceptDialog = true;
  await click("Run AST Extraction");
  await until("JSON.parse(localStorage.getItem('speccraft')).project.origin==='file:browser-project-b.py'");
  assert.deepEqual((await state()).specs, {});
  assert.equal((await state()).draft, null);
  assert.equal((await state()).diff, null);
  await evaluate("document.querySelector('[aria-label=\"Open AI Assistant\"]').click()");
  assert.equal(await evaluate("document.querySelector('.sc-right-ai-sidebar').innerText.includes('Detected')"), false);
  await evaluate("document.querySelector('[aria-label=\"Dismiss AI Assistant\"]').click()");
  await click("Project Archive (.zip / .py / .js)");
  const nextRoot = await send("DOM.getDocument");
  input = await send("DOM.querySelector", { nodeId: nextRoot.root.nodeId, selector: "#project-file-input" });
  await send("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [zipPath] });
  await click("Run AST Extraction");
  await until("JSON.parse(localStorage.getItem('speccraft')).project.origin==='file:browser-project-c.zip'");
  assert.equal((await state()).endpoints[0].path, "/only-b");
  pass("file/ZIP imports, cancel/accept replacement and project/AI context isolation");

  await click("Switch (1)");
  await edit("[aria-label=\"New workspace name\"]", "Workspace Two");
  await evaluate("document.querySelector('[aria-label=\"Create workspace\"]').click()");
  await until("JSON.parse(localStorage.getItem('speccraft_workspaces_v1')).items.length === 2");
  assert.equal((await state()).endpoints.length, 0);
  await click("Switch (2)");
  await evaluate("[...document.querySelectorAll('.sc-sidebar-project-card button')].find(b=>b.innerText.includes('(1)'))?.click()");
  await until("(JSON.parse(localStorage.getItem('speccraft')).endpoints || []).length === 1");
  pass("multiple device-local workspaces isolate endpoints and switch cleanly");

  await click("Switch to Local Mode");
  await click("Direct Code Editor");
  await click("Run AST Extraction");
  await until("JSON.parse(localStorage.getItem('speccraft')).parseMetadata.metrics?.engine==='Client-side Regex Fallback'");
  assert.ok((await state()).parseMetadata.diagnostics.some(d => d.message.includes('Limited local regex')));
  await navigate();
  assert.ok((await state()).parseMetadata.diagnostics.some(d => d.message.includes('Limited local regex')));
  await until("document.body.innerText.includes('Cloud API Connected')");
  pass("local snippet fallback is labeled and reduced-coverage diagnostics survive refresh");

  if (process.env.LIVE_GITHUB) {
    await edit("#github-repo-input", "https://github.com/poorav007/SpeccraftAI");
    await edit("#github-ref-input", "main");
    await click("Run AST Extraction");
    await until("JSON.parse(localStorage.getItem('speccraft')).project.origin==='https://github.com/poorav007/SpeccraftAI'", 50000);
    assert.equal((await state()).project.ref, "main");
    pass("live public GitHub import uses the requested repository and ref");
  }

  if (!process.env.SKIP_COLD_START) {
  // Health responses below are intentionally injected failure fixtures.
  healthUnavailable = true;
  await navigate();
  await edit("#github-repo-input", "https://github.com/example/browser-fixture");
  await until("document.body.innerText.includes('Connecting to backend')");
  assert.equal(await evaluate("document.querySelector('#github-repo-input').value"), "https://github.com/example/browser-fixture");
  pass("slow backend keeps import form mounted and input retained (injected 503)");
  console.log("Waiting for the real bounded 50-second retry budget...");
  await until("document.body.innerText.includes('Retry connection')", 60000);
  assert.equal(await evaluate("document.querySelector('#github-repo-input').value"), "https://github.com/example/browser-fixture");
  healthUnavailable = false;
  await click("Retry connection");
  await until("document.body.innerText.includes('Cloud API Connected')");
  assert.equal(await evaluate("document.querySelector('#github-repo-input').value"), "https://github.com/example/browser-fixture");
  pass("offline timeout, manual retry and real backend recovery retain input");

  }
  await send("Fetch.disable");
  for (const width of [360, 390, 768, 1024, 1366, 1440]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await evaluate("document.querySelector('[aria-label=\"Dismiss AI Assistant\"]')?.click()");
    await delay(300);
    assert.equal(await evaluate("[...document.querySelectorAll('[aria-label=\"Open AI Assistant\"]')].filter(b=>b.getClientRects().length && getComputedStyle(b).visibility!=='hidden').length"), 1);
    for (const screenBtn of ["Import", "API Explorer", "Specification", "Change Review", "Export & Share"]) {
      await click(screenBtn);
      await delay(150);
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"), `page overflow at ${width} on ${screenBtn}`);
    }
    await click("Import");
    await evaluate("document.querySelector('[aria-label=\"Open AI Assistant\"]').click()");
    await until("document.activeElement?.id==='ai-copilot-input'");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until("document.activeElement?.getAttribute('aria-label')==='Open AI Assistant'");
    await evaluate("[...document.querySelectorAll('[aria-label=\"Switch to light theme\"]')].find(b=>b.getClientRects().length)?.click()");
    await until("document.documentElement.dataset.theme==='light'");
    await evaluate("[...document.querySelectorAll('[aria-label=\"Switch to dark theme\"]')].find(b=>b.getClientRects().length)?.click()");
    await until("document.documentElement.dataset.theme==='dark'");
  }
  pass("single launcher and zero horizontal overflow across all screens at 360/390/768/1024/1366/1440px, keyboard Escape, and dark/light themes");
  await fs.mkdir("tmp", { recursive: true });
  await delay(400);
  const screenshot = await send("Page.captureScreenshot", { format: "png" });
  await fs.writeFile("tmp/phase1-browser.png", Buffer.from(screenshot.data, "base64"));
  assert.deepEqual(errors, [], "Uncaught browser exceptions");
  console.log(JSON.stringify({ passed: results.length, checks: results, uncaughtExceptions: errors }, null, 2));
} finally {
  await send("Fetch.disable").catch(() => {});
  await send("Page.close").catch(() => {});
  ws.close();
}
