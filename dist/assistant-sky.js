(function (root, factory) {
  const assistant = factory(root);

  if (typeof module === "object" && module.exports) {
    module.exports = assistant;
  } else {
    root.AssistantSkyFAQ = assistant;
    assistant.init(root.document);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const STOP_WORDS = new Set([
    "apa", "apakah", "bagaimana", "dimana", "gimana", "kapan", "kenapa",
    "siapa", "mengapa", "cara", "caranya", "untuk", "dari", "pada", "dan",
    "atau", "yang", "dengan", "ini", "itu", "saya", "aku", "kami", "kita",
    "bisa", "tolong", "dong", "sih", "nya", "ke", "di", "the", "how", "what",
    "where", "when", "who", "is", "to", "of", "and", "can", "i"
  ]);
  const SHORT_TERMS = new Set(["akg", "csv", "haccp", "lpdh", "lpj", "pdf", "pin", "po", "sppg", "spas1"]);
  const SYNONYM_GROUPS = [
    ["absen", "absensi", "kehadiran", "presensi", "relawan"],
    ["bank", "menu", "gizi", "nutrisi", "akg"],
    ["stok", "logistik", "gudang", "persediaan", "nota", "pembelian", "fefo", "kedaluwarsa", "batch", "kekurangan", "belanja"],
    ["persiapan", "distribusi", "dapur", "haccp", "porsi"],
    ["admin", "super", "akses", "login", "masuk", "akun"],
    ["laporan", "akuntan", "lpdh", "lpj", "keuangan", "audit", "kas"],
    ["ekspor", "export", "unduh", "download", "cetak", "print", "pdf", "csv"],
    ["tampilan", "tema", "gelap", "terang", "font", "warna"]
  ];
  const NO_MATCH_TEXT = "Maaf, saya belum menemukan jawaban yang cocok di panduan publik SPAS1. Coba gunakan kata kunci nama modul, atau hubungi admin melalui WhatsApp jika opsi tersebut tersedia.";

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function tokenize(value) {
    return Array.from(new Set(normalize(value).split(/\s+/).filter(function (word) {
      return word && !STOP_WORDS.has(word) && (word.length > 2 || SHORT_TERMS.has(word));
    })));
  }

  function expandTerms(words) {
    const expanded = new Set(words);
    SYNONYM_GROUPS.forEach(function (group) {
      if (group.some(function (word) { return expanded.has(word); })) {
        group.forEach(function (word) { expanded.add(word); });
      }
    });
    return Array.from(expanded);
  }

  function scoreText(value, terms) {
    const words = new Set(tokenize(value));
    return terms.reduce(function (score, term) {
      return score + (words.has(term) ? 1 : 0);
    }, 0);
  }

  function rankEntries(query, entries) {
    const terms = expandTerms(tokenize(query));
    if (!terms.length || !Array.isArray(entries)) return [];

    return entries.map(function (entry, index) {
      const snippets = Array.isArray(entry.snippets) ? entry.snippets : [];
      const snippetScores = snippets.map(function (snippet) {
        return scoreText(snippet, terms);
      });
      const titleScore = scoreText(entry.title, terms);
      const bodyScore = snippetScores.reduce(function (sum, score) { return sum + score; }, 0);
      return {
        entry: entry,
        index: index,
        score: titleScore * 3 + bodyScore,
        snippetScores: snippetScores
      };
    }).filter(function (item) {
      return item.score > 0;
    }).sort(function (left, right) {
      return right.score - left.score || left.index - right.index;
    });
  }

  function answerFromEntries(query, entries) {
    const ranked = rankEntries(query, entries);
    const best = ranked[0];
    if (!best || best.score < 3) {
      return { matched: false, title: "", snippets: [], text: NO_MATCH_TEXT };
    }

    let relevantSnippets = best.entry.snippets
      .map(function (snippet, index) {
        return { text: snippet, score: best.snippetScores[index], index: index };
      })
      .filter(function (snippet) { return snippet.score > 0; })
      .sort(function (left, right) {
        return right.score - left.score || left.index - right.index;
      })
      .slice(0, 3)
      .map(function (snippet) { return snippet.text; });

    if (!relevantSnippets.length) {
      relevantSnippets = best.entry.snippets.slice(0, 2);
    }

    const text = "Bagian panduan yang paling relevan: " + best.entry.title +
      "\n\n" + relevantSnippets.map(function (snippet) { return "• " + snippet; }).join("\n") +
      "\n\nJika langkah atau menu berbeda, hak akses akun Anda mungkin tidak sama.";
    return {
      matched: true,
      title: best.entry.title,
      snippets: relevantSnippets,
      text: text.slice(0, 1800)
    };
  }

  function getRelevantContext(query, entries) {
    const ranked = rankEntries(query, entries).filter(function (item) {
      return item.score >= 3;
    }).slice(0, 3);
    if (!ranked.length) return "";

    return ranked.map(function (item) {
      let snippets = item.entry.snippets
        .map(function (snippet, index) {
          return { text: snippet, score: item.snippetScores[index], index: index };
        })
        .filter(function (snippet) { return snippet.score > 0; })
        .sort(function (left, right) {
          return right.score - left.score || left.index - right.index;
        })
        .slice(0, 2)
        .map(function (snippet) { return snippet.text; });
      if (!snippets.length) snippets = item.entry.snippets.slice(0, 1);
      return "## " + item.entry.title + "\n" + snippets.map(function (snippet) {
        return "- " + snippet;
      }).join("\n");
    }).join("\n\n").slice(0, 4800);
  }

  function collectEntries(document) {
    if (!document || typeof document.querySelectorAll !== "function") return [];

    const roots = Array.from(document.querySelectorAll(".home-project-info-content"));
    const sections = roots.reduce(function (all, root) {
      return all.concat(Array.from(root.querySelectorAll(".home-project-info-section")));
    }, []);
    const sectionEntries = sections.map(function (section) {
      const heading = section.querySelector("h3, h4");
      const snippets = Array.from(section.querySelectorAll("li, p"))
        .map(function (node) { return node.textContent.trim(); })
        .filter(Boolean)
        .map(function (text) { return text.slice(0, 500); });
      return {
        title: heading ? heading.textContent.trim() : "Panduan SPAS1",
        snippets: snippets
      };
    });
    const intro = roots.map(function (root) {
      const paragraph = root.querySelector("p");
      return paragraph ? paragraph.textContent.trim() : "";
    }).filter(Boolean);
    const moduleNames = sectionEntries.map(function (entry) { return entry.title; }).filter(Boolean);

    return [{
      title: "Ringkasan SPAS1",
      snippets: intro.concat(moduleNames.length ? ["Modul yang dibahas: " + moduleNames.join("; ")] : [])
    }].concat(sectionEntries);
  }

  function init(document) {
    if (!document || typeof document.getElementById !== "function") return;

    const toggle = document.getElementById("assistantSkyToggle");
    const panel = document.getElementById("assistantSkyPanel");
    const close = document.getElementById("assistantSkyClose");
    const form = document.getElementById("assistantSkyForm");
    const input = document.getElementById("assistantSkyInput");
    const messages = document.getElementById("assistantSkyMessages");
    const sendButton = document.getElementById("assistantSkySend");
    const guideButton = document.getElementById("assistantSkyGuide");
    if (!toggle || !panel || !close || !form || !input || !messages) return;

    const entries = collectEntries(document);

    function setOpen(open) {
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) input.focus();
      else toggle.focus();
    }

    function appendMessage(text, kind) {
      const message = document.createElement("div");
      message.className = "assistant-sky-message assistant-sky-message--" + kind;
      message.textContent = text;
      messages.appendChild(message);
      messages.scrollTop = messages.scrollHeight;
      return message;
    }

    function appendAssistantAnswer(answer, sources) {
      const message = document.createElement("div");
      message.className = "assistant-sky-message assistant-sky-message--bot";
      const answerText = document.createElement("div");
      answerText.textContent = answer;
      message.appendChild(answerText);

      const safeSources = [];
      if (Array.isArray(sources)) {
        for (const source of sources) {
          if (!source || typeof source.url !== "string") continue;
          try {
            const url = new URL(source.url);
            if (url.protocol !== "https:") continue;
            safeSources.push({
              title: typeof source.title === "string" && source.title.trim()
                ? source.title.trim().slice(0, 200)
                : url.hostname,
              url: url.href
            });
          } catch {
            continue;
          }
          if (safeSources.length === 5) break;
        }
      }

      if (safeSources.length) {
        const sourceList = document.createElement("div");
        sourceList.className = "assistant-sky-sources";
        const label = document.createElement("strong");
        label.textContent = "Sumber web:";
        sourceList.appendChild(label);
        const list = document.createElement("ul");
        for (const source of safeSources) {
          const item = document.createElement("li");
          const link = document.createElement("a");
          link.href = source.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = source.title;
          item.appendChild(link);
          list.appendChild(item);
        }
        sourceList.appendChild(list);
        message.appendChild(sourceList);
      }

      messages.appendChild(message);
      messages.scrollTop = messages.scrollHeight;
    }

    async function requestAssistant(question, context) {
      const controller = new root.AbortController();
      const timeout = root.setTimeout(function () { controller.abort(); }, 15000);
      try {
        const response = await root.fetch(
          new URL("/api/assistant-sky", root.location.href).toString(),
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ question: question, context: context }),
            signal: controller.signal
          }
        );
        let result;
        try {
          result = await response.json();
        } catch {
          throw new Error("Respons Assistant Sky tidak dapat dibaca.");
        }
        if (!response.ok) {
          throw new Error(typeof result.error === "string" ? result.error : "Layanan AI sedang tidak tersedia.");
        }
        if (!result || typeof result.answer !== "string" || !result.answer.trim()) {
          throw new Error("Assistant Sky tidak menghasilkan jawaban.");
        }
        return {
          answer: result.answer.trim(),
          sources: Array.isArray(result.sources) ? result.sources : []
        };
      } catch (error) {
        if (error && error.name === "AbortError") {
          throw new Error("Permintaan AI melewati batas 15 detik. Coba lagi sebentar lagi.");
        }
        throw error;
      } finally {
        root.clearTimeout(timeout);
      }
    }

    async function handleQuestion(question) {
      const localAnswer = answerFromEntries(question, entries);
      const context = getRelevantContext(question, entries) ||
        "Tidak ditemukan kutipan panduan publik yang cocok dengan pertanyaan ini.";

      const status = appendMessage("Sedang mencari informasi dari berbagai sumber...", "status");
      if (sendButton) sendButton.disabled = true;
      try {
        const result = await requestAssistant(question, context);
        status.remove();
        appendAssistantAnswer(result.answer, result.sources);
      } catch (error) {
        status.remove();
        const reason = error instanceof Error ? error.message : "Kesalahan tidak diketahui.";
        appendMessage(
          "Assistant AI belum dapat menjawab: " + reason + "\n\n" + localAnswer.text,
          "bot"
        );
      } finally {
        if (sendButton) sendButton.disabled = false;
        input.focus();
      }
    }

    toggle.addEventListener("click", function () {
      setOpen(panel.hidden);
    });
    close.addEventListener("click", function () { setOpen(false); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !panel.hidden) setOpen(false);
    });
    input.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      if (typeof form.requestSubmit === "function") form.requestSubmit();
      else if (sendButton) sendButton.click();
    });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      const question = input.value.trim();
      if (!question || (sendButton && sendButton.disabled)) return;
      appendMessage(question, "user");
      input.value = "";
      void handleQuestion(question);
    });

    if (guideButton) {
      guideButton.addEventListener("click", function () {
        setOpen(false);
        if (typeof root.bukaInfoProyek === "function") {
          root.bukaInfoProyek();
        }
      });
    }
  }

  return {
    answerFromEntries: answerFromEntries,
    collectEntries: collectEntries,
    getRelevantContext: getRelevantContext,
    init: init
  };
});
