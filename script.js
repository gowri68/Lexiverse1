"use strict";
// localStorage helpers
function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { console.warn("Storage unavailable"); }
}
const getBook = () => read("dict:wordbook", []);
const saveBook = book => write("dict:wordbook", book);

const API = "https://api.dictionaryapi.dev/api/v2/entries/en/";
const WEEK = 7 * 24 * 60 * 60 * 1000;

// Convert the API response into our own simple shape
function normalise(entries) {
  const meanings = entries.flatMap(e => e.meanings);
  return {
    word: entries[0].word,
    phonetic: entries[0].phonetic || entries[0].phonetics?.find(p => p.text)?.text || "",
    audio: entries.flatMap(e => e.phonetics || []).find(p => p.audio)?.audio || "",
    meanings: meanings.map(m => ({
      part: m.partOfSpeech,
      definitions: m.definitions.slice(0, 5),
      synonyms: (m.synonyms || []).slice(0, 8),
      antonyms: (m.antonyms || []).slice(0, 8)
    }))
  };
}

async function lookup(word) {
  const cache = read("dict:cache", {});
  const hit = cache[word];
  if (hit && Date.now() - hit.fetchedAt < WEEK) return hit.data;
  let res;
  try { res = await fetch(API + encodeURIComponent(word)); }
  catch {
    if (hit) return hit.data;
    throw new Error("You seem to be offline. Only cached words are available.");
  }
  if (res.status === 404) throw new Error(`No entry for '${word}'.`);
  if (res.status === 429) throw new Error("Too many requests. Wait a minute and try again.");
  if (!res.ok) throw new Error("Dictionary service is unavailable.");
  const data = normalise(await res.json());
  cache[word] = { data, fetchedAt: Date.now() };
  write("dict:cache", cache);
  return data;
}

// DOM rendering functions
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const chips = list => list.map(w => `<button data-word="${esc(w)}">${esc(w)}</button>`).join("") || "None";

function renderWord(d) {
  $("result").innerHTML = `<h2>${esc(d.word)}</h2><p>${esc(d.phonetic)}</p>
    ${d.audio ? `<audio controls src="${esc(d.audio)}"></audio>` : "<p>Audio unavailable.</p>"}
    <button id="speak">🔊 Read aloud</button><button id="save">Save word</button>` +
    d.meanings.map(m => `<h3>${esc(m.part)}</h3><ol>${m.definitions.map(x =>
      `<li>${esc(x.definition)}${x.example ? `<br><em>${esc(x.example)}</em>` : ""}</li>`).join("")}</ol>
      <p>Synonyms: ${chips(m.synonyms)}</p><p>Antonyms: ${chips(m.antonyms)}</p>`).join("");
}

function renderBook(book, query = "") {
  const q = query.toLowerCase();
  const shown = book.filter(w => `${w.word} ${w.tags}`.toLowerCase().includes(q));
  $("list").innerHTML = shown.map(w => `<div class="card" data-id="${esc(w.word)}">
    <h3>${esc(w.word)}</h3><p>${esc(w.meaning)}</p><small>Added ${esc(w.addedAt)}</small>
    <input data-field="note" aria-label="Note" placeholder="Note" value="${esc(w.note)}">
    <input data-field="tags" aria-label="Tags" placeholder="Tags" value="${esc(w.tags)}">
    <button data-word="${esc(w.word)}">Open</button><button data-remove>Remove</button></div>`).join("")
    || "<p>No words here yet. Search and save one.</p>";
}

// Entry point

const DAY = 86400000;
const words = ["able", "accept", "achieve", "active", "admire", "adventure", "amazing", "ancient", "balance", "beautiful", "believe", "benefit", "bright", "brilliant", "calm", "capable", "careful", "celebrate", "challenge", "change", "cheerful", "clever", "confident", "courage", "create", "curious", "decide", "delight", "describe", "develop", "discover", "dream", "eager", "educate", "effort", "eloquent", "empathy", "energy", "enjoy", "explore", "fair", "faith", "famous", "fantastic", "freedom", "friend", "generous", "gentle", "genuine", "gratitude", "growth", "happy", "harmony", "honest", "hope", "humble", "imagine", "improve", "inspire", "journey", "joy", "justice", "kindness", "knowledge", "language", "learn", "library", "lively", "luminous", "magnificent", "memory", "mindful", "moment", "nature", "noble", "observe", "opinion", "optimistic", "patient", "peace", "perfect", "persevere", "polite", "positive", "practice", "proud", "purpose", "quality", "quiet", "reason", "reflect", "resilience", "respect", "serendipity", "sincere", "skill", "smile", "strength", "success", "support", "thoughtful", "tranquil", "trust", "understand", "unique", "value", "victory", "vivid", "wisdom", "wonder", "wonderful", "zeal"];
let current = null, selected = -1, timer;
const shuffle = list => [...list].sort(() => Math.random() - 0.5);
const due = () => getBook().filter(w => w.nextReview <= Date.now());

function refresh() {
  renderBook(getBook(), $("filter").value);
  $("revision").textContent = `${due().length} word(s) due.`;
  $("recent").innerHTML = "Recent: " + read("dict:recent", []).map(w => `<button data-word="${esc(w)}">${esc(w)}</button>`).join("");
}

async function search(raw) {
  const word = raw.trim().toLowerCase();
  clearTimeout(timer);
  $("suggestions").innerHTML = "";
  if (!/^[a-z' -]+$/.test(word)) { $("result").textContent = "Enter a valid English word."; return; }
  $("input").value = word;
  $("result").textContent = "Loading...";
  try {
    current = await lookup(word);
    renderWord(current);
    write("dict:recent", [word, ...read("dict:recent", []).filter(w => w !== word)].slice(0, 5));
    refresh();
    $("speak").onclick = () => {
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(current.word));
    };
    $("save").onclick = saveCurrent;
  } catch (error) {
    const near = words.filter(w => w.startsWith(word.slice(0, 2))).slice(0, 5);
    $("result").innerHTML = `<p>${esc(error.message)}</p><p>Try: ${near.map(w => `<button data-word="${esc(w)}">${esc(w)}</button>`).join("")}</p>`;
  }
}

function saveCurrent() {
  const book = getBook();
  if (book.some(w => w.word === current.word)) { $("save").textContent = "Already saved"; return; }
  book.push({ word: current.word, phonetic: current.phonetic, meaning: current.meanings[0].definitions[0].definition,
    note: "", tags: "", addedAt: new Date().toLocaleDateString("en-IN"), box: 1, nextReview: Date.now() });
  saveBook(book);
  refresh();
  $("save").textContent = "Saved ✓";
}

// Type-ahead with debounce and arrow keys
$("input").addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const q = $("input").value.trim().toLowerCase();
    selected = -1;
    $("suggestions").innerHTML = q ? words.filter(w => w.startsWith(q)).slice(0, 6)
      .map(w => `<li role="option" data-word="${esc(w)}">${esc(w)}</li>`).join("") : "";
  }, 200);
});
$("input").addEventListener("keydown", e => {
  const items = [...$("suggestions").children];
  if (e.key === "Escape") $("suggestions").innerHTML = "";
  if (!items.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    selected = e.key === "ArrowDown" ? (selected + 1) % items.length : (selected <= 0 ? items.length : selected) - 1;
    items.forEach((li, i) => li.setAttribute("aria-selected", i === selected));
  }
  if (e.key === "Enter" && items[selected]) $("input").value = items[selected].dataset.word;
});
$("form").onsubmit = e => { e.preventDefault(); search($("input").value); };

// One listener for every word chip
document.addEventListener("click", e => {
  const word = e.target.dataset.word;
  if (word) { search(word); $("search").scrollIntoView({ behavior: "smooth" }); }
  if (e.target.dataset.remove !== undefined) {
    const id = e.target.closest("[data-id]").dataset.id;
    saveBook(getBook().filter(w => w.word !== id));
    refresh();
  }
});
$("list").addEventListener("change", e => {
  const book = getBook();
  const id = e.target.closest("[data-id]").dataset.id;
  book.find(w => w.word === id)[e.target.dataset.field] = e.target.value.trim();
  saveBook(book);
});
$("filter").oninput = () => renderBook(getBook(), $("filter").value);

// Export
function download(text, name, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("json").onclick = () => download(JSON.stringify(getBook(), null, 2), "wordbook.json", "application/json");
$("csv").onclick = () => {
  const rows = [["word", "meaning", "note", "tags", "addedAt"], ...getBook().map(w => [w.word, w.meaning, w.note, w.tags, w.addedAt])];
  download("\uFEFF" + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n"), "wordbook.csv", "text/csv");
};

// Revision: Leitner boxes, days 1, 2, 4, 8, 16
$("revise").onclick = () => {
  const item = due()[0];
  const area = $("revision");
  if (!item) { area.textContent = "All caught up!"; return; }
  area.innerHTML = `<h4>${esc(item.word)}</h4><button id="reveal">Reveal meaning</button>`;
  $("reveal").onclick = () => {
    area.innerHTML = `<h4>${esc(item.word)}</h4><p>${esc(item.meaning)}</p>
      <button data-grade="known">Known</button><button data-grade="unsure">Unsure</button><button data-grade="unknown">Unknown</button>`;
    area.querySelectorAll("[data-grade]").forEach(b => b.onclick = () => {
      const book = getBook();
      const w = book.find(x => x.word === item.word);
      if (w) {
        const g = b.dataset.grade;
        w.box = g === "known" ? Math.min(w.box + 1, 5) : g === "unsure" ? w.box : 1;
        w.nextReview = Date.now() + 2 ** (w.box - 1) * DAY;
        saveBook(book);
      }
      refresh();
    });
  };
};

// Quiz: up to 10 questions from saved words
$("start").onclick = () => {
  const book = getBook();
  const area = $("quiz");
  if (book.length < 4) { area.textContent = "Save at least 4 words."; return; }
  const pool = shuffle(book);
  const total = 10;
  let n = 0, score = 0;
  (function ask() {
    if (n === total) { area.textContent = `Score: ${score} / ${total}`; return; }
    const q = pool[n % pool.length]; // words repeat if fewer than 10 are saved
    const options = shuffle([q, ...shuffle(book.filter(w => w.word !== q.word)).slice(0, 3)]);
    area.innerHTML = `<p>${n + 1}/${total}: <b>${esc(q.word)}</b></p>
      <div class="options">${options.map(o => `<button>${esc(o.meaning)}</button>`).join("")}</div>`;
    const buttons = [...area.querySelectorAll("button")];
    buttons.forEach((b, i) => b.onclick = () => {
      if (options[i] === q) score++; else b.classList.add("wrong");
      buttons[options.indexOf(q)].classList.add("right");
      buttons.forEach(x => x.disabled = true);
      n++;
      setTimeout(ask, 1200);
    });
  })();
};

// Start: word of the day
$("daily").textContent = $("daily").dataset.word = words[Math.floor(Date.now() / DAY) % words.length];
refresh();
