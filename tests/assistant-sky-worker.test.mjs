import assert from "node:assert/strict";
import test from "node:test";
import { onRequest } from "../functions/api/assistant-sky.js";

const origin = "https://spas1.my.id";

function createRequest(payload, options = {}) {
  return new Request(origin + "/api/assistant-sky", {
    method: options.method || "POST",
    headers: {
      Origin: options.origin || origin,
      "Content-Type": options.contentType || "application/json"
    },
    body: typeof payload === "string" ? payload : JSON.stringify(payload)
  });
}

test("Pages Function uses the bounded Workers AI model and returns its answer", async () => {
  let model;
  let options;
  const response = await onRequest({
    request: createRequest({
      question: "Bagaimana melihat stok?",
      context: "Buka modul Stok untuk melihat persediaan."
    }),
    env: {
      AI: {
        async run(modelName, modelOptions) {
          model = modelName;
          options = modelOptions;
          return {
            choices: [{
              message: {
                content: "Buka modul Stok.",
                annotations: [{
                  type: "url_citation",
                  url_citation: {
                    title: "Panduan stok",
                    url: "https://example.com/stok"
                  }
                }]
              }
            }]
          };
        }
      }
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    answer: "Buka modul Stok.",
    sources: [{ title: "Panduan stok", url: "https://example.com/stok" }]
  });
  assert.equal(model, "@cf/zai-org/glm-4.7-flash");
  assert.equal(options.max_completion_tokens, 256);
  assert.equal(options.chat_template_kwargs.enable_thinking, false);
  assert.deepEqual(options.web_search_options, { search_context_size: "medium" });
  assert.equal(options.messages[0].role, "system");
});

test("Pages Function can generate the Assistant Sky identity response without a matching guide snippet", async () => {
  let invoked = false;
  const response = await onRequest({
    request: createRequest({
      question: "Kamu siapa?",
      context: "Tidak ditemukan kutipan panduan publik yang cocok dengan pertanyaan ini."
    }),
    env: {
      AI: {
        async run(modelName, modelOptions) {
          invoked = true;
          assert.match(modelOptions.messages[0].content, /Assistant Sky/);
          return { choices: [{ message: { content: "Saya Assistant Sky, asisten AI untuk panduan publik SPAS1." } }] };
        }
      }
    }
  });

  assert.equal(response.status, 200);
  assert.equal(invoked, true);
  assert.deepEqual(await response.json(), {
    answer: "Saya Assistant Sky, asisten AI untuk panduan publik SPAS1.",
    sources: []
  });
});

test("Pages Function answers who Sky is without calling Workers AI", async () => {
  const expectedAnswer = "Iamsky adalah seorang Fullstack Developer, pegiat Cyber Security, dan author of spas1.my.id. Saya Assistant Sky, AI untuk panduan SPAS1.";
  for (const question of ["siapa sky", "siapa itu sky?", "siapa Iamsky dong"]) {
    const response = await onRequest({
      request: createRequest({
        question,
        context: "Tidak ditemukan kutipan panduan publik yang cocok dengan pertanyaan ini."
      }),
      env: {}
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { answer: expectedAnswer, sources: [] });
  }
});

test("Pages Function reads nested Workers AI response formats", async () => {
  const response = await onRequest({
    request: createRequest({
      question: "Bagaimana melihat stok?",
      context: "Buka modul Stok."
    }),
    env: {
      AI: {
        async run() {
          return { result: { response: "Buka modul Stok." } };
        }
      }
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { answer: "Buka modul Stok.", sources: [] });
});

test("Pages Function ignores unsafe and duplicate web citations", async () => {
  const response = await onRequest({
    request: createRequest({
      question: "Apa kabar terbaru?",
      context: "Tidak ditemukan kutipan panduan publik yang cocok dengan pertanyaan ini."
    }),
    env: {
      AI: {
        async run() {
          return {
            choices: [{
              message: {
                content: "Berikut ringkasannya.",
                annotations: [
                  { type: "url_citation", url_citation: { title: "HTTPS", url: "https://example.com/news" } },
                  { type: "url_citation", url_citation: { title: "Duplikat", url: "https://example.com/news" } },
                  { type: "url_citation", url_citation: { title: "Insecure", url: "http://example.com/news" } },
                  { type: "url_citation", url_citation: { title: "Script", url: "javascript:alert(1)" } },
                  { type: "other", url_citation: { title: "Wrong annotation", url: "https://example.org/news" } }
                ]
              }
            }]
          };
        }
      }
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    answer: "Berikut ringkasannya.",
    sources: [{ title: "HTTPS", url: "https://example.com/news" }]
  });
});

test("Pages Function turns Markdown citations into safe source links", async () => {
  const response = await onRequest({
    request: createRequest({
      question: "Apa itu Workers AI?",
      context: "Tidak ditemukan kutipan panduan publik yang cocok dengan pertanyaan ini."
    }),
    env: {
      AI: {
        async run() {
          return {
            response: "Layanan AI di edge.\n\n**Sumber Web:**\n* [Dokumentasi Cloudflare](https://developers.cloudflare.com/workers-ai/)"
          };
        }
      }
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    answer: "Layanan AI di edge.",
    sources: [{
      title: "Dokumentasi Cloudflare",
      url: "https://developers.cloudflare.com/workers-ai/"
    }]
  });
});

test("Pages Function extracts plain HTTPS links as sources", async () => {
  const response = await onRequest({
    request: createRequest({
      question: "Cari pengumuman model terbaru.",
      context: "Tidak ditemukan kutipan panduan publik yang cocok dengan pertanyaan ini."
    }),
    env: {
      AI: {
        async run() {
          return {
            response: "Pengumuman model terbaru.\n\n**Judul:** Blog Cloudflare\n**Tautan:** https://blog.cloudflare.com/workers-ai-models/"
          };
        }
      }
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    answer: "Pengumuman model terbaru.",
    sources: [{
      title: "Blog Cloudflare",
      url: "https://blog.cloudflare.com/workers-ai-models/"
    }]
  });
});

test("Pages Function rejects credentials before sending anything to Workers AI", async () => {
  let invoked = false;
  const response = await onRequest({
    request: createRequest({
      question: "Username: skyuser123",
      context: "Buka modul Stok."
    }),
    env: { AI: { async run() { invoked = true; } } }
  });

  assert.equal(response.status, 400);
  assert.equal(invoked, false);
});

test("Pages Function rejects cross-origin requests", async () => {
  let invoked = false;
  const response = await onRequest({
    request: createRequest({
      question: "Bagaimana melihat stok?",
      context: "Buka modul Stok."
    }, { origin: "https://attacker.example" }),
    env: { AI: { async run() { invoked = true; } } }
  });

  assert.equal(response.status, 403);
  assert.equal(invoked, false);
});

test("Pages Function rejects oversized payloads and reports missing AI binding", async () => {
  const oversized = await onRequest({
    request: createRequest({
      question: "Apa?",
      context: "x".repeat(8100)
    }),
    env: { AI: { async run() {} } }
  });
  assert.equal(oversized.status, 413);

  const unconfigured = await onRequest({
    request: createRequest({
      question: "Bagaimana melihat stok?",
      context: "Buka modul Stok."
    }),
    env: {}
  });
  assert.equal(unconfigured.status, 503);
});
