const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assistant = require("../assistant-sky.js");

const root = path.resolve(__dirname, "..");

function createElement() {
  return {
    children: [],
    listeners: {},
    addEventListener(type, listener) { this.listeners[type] = listener; },
    appendChild(child) { child.parent = this; this.children.push(child); return child; },
    focus() {},
    remove() {
      if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
    },
    setAttribute(name, value) { this[name] = value; }
  };
}

test("Assistant Sky finds a relevant public guide entry", () => {
  const result = assistant.answerFromEntries("Bagaimana cara relawan absen pakai PIN?", [
    { title: "Absensi Relawan", snippets: ["Relawan masuk ke menu absensi dan memasukkan PIN."] },
    { title: "Menu Gizi", snippets: ["Isi data bahan pada kalkulator AKG."] }
  ]);

  assert.equal(result.matched, true);
  assert.equal(result.title, "Absensi Relawan");
  assert.match(result.text, /PIN/);
});

test("Enter submits the question and a successful AI answer replaces the pending status", async () => {
  const ids = [
    "assistantSkyToggle",
    "assistantSkyPanel",
    "assistantSkyClose",
    "assistantSkyForm",
    "assistantSkyInput",
    "assistantSkyMessages",
    "assistantSkySend",
    "assistantSkyGuide"
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, createElement()]));
  elements.assistantSkyForm.requestSubmit = function () {
    this.listeners.submit({ preventDefault() {} });
  };
  const document = {
    addEventListener() {},
    createElement,
    getElementById(id) { return elements[id] || null; },
    querySelectorAll() { return []; }
  };
  const previousFetch = globalThis.fetch;
  const previousLocation = globalThis.location;
  globalThis.fetch = async () => ({
    ok: true,
    async json() {
      return {
        answer: "Saya Assistant Sky.",
        sources: [
          { title: "Dokumentasi", url: "https://example.com/docs" },
          { title: "Insecure", url: "http://example.com/unsafe" },
          { title: "Script", url: "javascript:alert(1)" }
        ]
      };
    }
  });
  globalThis.location = { href: "https://spas1.my.id/" };

  try {
    assistant.init(document);
    elements.assistantSkyInput.value = "Kamu siapa?";
    let prevented = false;
    elements.assistantSkyInput.listeners.keydown({
      key: "Enter",
      shiftKey: false,
      isComposing: false,
      preventDefault() { prevented = true; }
    });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(prevented, true);
    assert.equal(elements.assistantSkyMessages.children.length, 2);
    assert.equal(elements.assistantSkyMessages.children[0].textContent, "Kamu siapa?");
    const answer = elements.assistantSkyMessages.children[1];
    assert.equal(answer.children[0].textContent, "Saya Assistant Sky.");
    const link = answer.children[1].children[1].children[0].children[0];
    assert.equal(link.href, "https://example.com/docs");
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener noreferrer");
    assert.equal(link.textContent, "Dokumentasi");
    assert.equal(elements.assistantSkySend.disabled, false);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousLocation === undefined) delete globalThis.location;
    else globalThis.location = previousLocation;
  }
});

test("Assistant Sky gives a clear fallback when the guide has no answer", () => {
  const result = assistant.answerFromEntries("Kenapa jaringan wifi saya putus?", [
    { title: "Absensi Relawan", snippets: ["Masukkan PIN pada menu absensi."] }
  ]);

  assert.equal(result.matched, false);
  assert.match(result.text, /belum menemukan jawaban/i);
});

test("Assistant Sky extracts only relevant public guide snippets for the model", () => {
  const context = assistant.getRelevantContext("Bagaimana cara relawan absen pakai PIN?", [
    { title: "Absensi Relawan", snippets: ["Relawan masuk ke menu absensi dan memasukkan PIN."] },
    { title: "Menu Gizi", snippets: ["Isi data bahan pada kalkulator AKG."] }
  ]);

  assert.match(context, /Absensi Relawan/);
  assert.match(context, /memasukkan PIN/);
  assert.doesNotMatch(context, /kalkulator AKG/);
});

test("server-side policy blocks credential values but permits generic recovery questions", async () => {
  const { containsSensitiveData } = await import("../functions/_shared/assistant-sky-policy.mjs");

  assert.equal(containsSensitiveData("Username: iamskyy"), true);
  assert.equal(containsSensitiveData("OTP 123456"), true);
  assert.equal(containsSensitiveData("sky@example.com"), true);
  assert.equal(containsSensitiveData("Bagaimana reset password karena lupa?"), false);
});

test("source and published homepage both expose generative Assistant Sky and WhatsApp handoff", () => {
  for (const file of ["app/index.html", "dist/app/index.html"]) {
    const html = fs.readFileSync(path.join(root, file), "utf8");
    const scriptFile = file === "app/index.html" ? "assistant-sky.js" : "dist/assistant-sky.js";
    const script = fs.readFileSync(path.join(root, scriptFile), "utf8");
    assert.match(html, /src="\/assistant-sky\.js"/, file);
    assert.match(html, /id="assistantSkyToggle"/, file);
    assert.match(html, /id="assistantSkyWhatsapp"/, file);
    assert.match(html, /Jangan masukkan sandi, username aktual, PIN, OTP, email, atau nomor telepon di dalam chat Assistant Sky/, file);
    assert.doesNotMatch(html, /Pertanyaan dan kutipan panduan publik diproses oleh Cloudflare Workers AI/, file);
    assert.match(script, /\/api\/assistant-sky/, scriptFile);
    assert.match(script, /Tidak ditemukan kutipan panduan publik yang cocok/, scriptFile);
    assert.match(script, /setTimeout\(function \(\) \{ controller\.abort\(\); \}, 15000\)/, scriptFile);
    assert.match(script, /event\.key !== "Enter" \|\| event\.shiftKey \|\| event\.isComposing/, scriptFile);
    assert.match(script, /form\.requestSubmit\(\)/, scriptFile);
    assert.match(script, /return message;/, scriptFile);
    assert.doesNotMatch(script, /SPAS1_SUPABASE|functions\/v1\/assistant-sky/, scriptFile);
    assert.doesNotMatch(html, /id="whatsappFloat"/, file);
  }
});

test("Assistant Sky uses a full-screen panel on mobile in source and published homepages", () => {
  for (const file of ["app/index.html", "dist/app/index.html"]) {
    const html = fs.readFileSync(path.join(root, file), "utf8");
    const assistantStylesStart = html.indexOf("/* Assistant Sky");
    const mobileRuleStart = html.indexOf("@media (max-width: 768px) {", assistantStylesStart);
    const panelStart = html.indexOf(".assistant-sky-panel {", mobileRuleStart);
    const panelEnd = html.indexOf("}", panelStart);
    const panelStyles = html.slice(panelStart, panelEnd);

    assert.notEqual(assistantStylesStart, -1, file);
    assert.notEqual(mobileRuleStart, -1, file);
    assert.match(panelStyles, /top:\s*0;/, file);
    assert.match(panelStyles, /right:\s*0;/, file);
    assert.match(panelStyles, /bottom:\s*0;/, file);
    assert.match(panelStyles, /left:\s*0;/, file);
    assert.match(panelStyles, /z-index:\s*99999;/, file);
  }
});

test("Cloudflare Pages Function uses Workers AI without provider secrets or Supabase rate-limit storage", () => {
  const functionSource = fs.readFileSync(path.join(root, "functions/api/assistant-sky.js"), "utf8");
  const config = fs.readFileSync(path.join(root, "supabase/config.toml"), "utf8");

  assert.match(functionSource, /@cf\/zai-org\/glm-4\.7-flash/);
  assert.match(functionSource, /env\.AI\.run/);
  assert.match(functionSource, /containsSensitiveData\(question\) \|\| containsSensitiveData\(context\)/);
  assert.match(functionSource, /max_completion_tokens: MAX_COMPLETION_TOKENS/);
  assert.match(functionSource, /web_search_options: \{ search_context_size: "medium" \}/);
  assert.match(functionSource, /function getSources\(result, answer\)/);
  assert.match(functionSource, /originMatches/);
  assert.doesNotMatch(functionSource, /AZURE_OPENAI|SUPABASE.*KEY/i);
  assert.doesNotMatch(config, /\[functions\.assistant-sky\]/);
});
