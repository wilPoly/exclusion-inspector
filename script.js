const rulesSourceEl = document.getElementById("rulesSource");
const csvBlock = document.getElementById("csvBlock");
const jsonBlock = document.getElementById("jsonBlock");
const jsonInputEl = document.getElementById("jsonInput");
const jsonIsHtmlEl = document.getElementById("jsonIsHtml");

rulesSourceEl.addEventListener("change", () => {
  clearResults();
  const mode = rulesSourceEl.value;
  csvBlock.style.display = mode === "csv" ? "block" : "none";
  jsonBlock.style.display = mode === "json" ? "block" : "none";
});

// Extract JSON from HTML page source.
// Strategy:
// 1) Prefer <script type="application/json" ...> ..<\/script>
// 2) If multiple, try each until one parses and contains excluded_paths.

function extractJsonFromHtml(html) {
  const src = (html || "").trim();
  if (!src) return "";

  // 1) Prefer <script id="weglot-data" ...> ... </script>
  // Attributes can be in any order. We match the opening script ... that contains id="weglot-data".
    const byIdRe = /<script[^>]*id=["']weglot-data["'][^>]*>([\s\S]*?)<\/script>/i;

  const byIdMatch = src.match(byIdRe);
  if (byIdMatch && byIdMatch[1] != null) {
    const raw = byIdMatch[1].trim();
    const decoded = decodeHtmlEntities(raw);

    // Return whichever parses (raw first, then decoded)
    if (isValidJson(raw)) return raw;
    if (isValidJson(decoded)) return decoded;

    // If neither parses, still return raw so the caller can surface a useful error
    return raw;
  }

  // 2) Fallback: scan any <script type="...json..."> blocks
  const scriptRe =
    /<script\b[^>]*type\s*=\s*["']([^"']*json[^"']*)["'][^>]*>([\s\S]*?)<\/script>/gi;

  const candidates = [];
  let m;
  while ((m = scriptRe.exec(src)) !== null) {
    const content = (m[2] || "").trim();
    if (content) candidates.push(content);
  }

  if (candidates.length === 0) return src; // maybe user pasted raw JSON

  for (const content of candidates) {
    const decoded = decodeHtmlEntities(content);
    if (isValidJson(content) && getExcludedPathsArray(JSON.parse(content))) return content;
    if (isValidJson(decoded) && getExcludedPathsArray(JSON.parse(decoded))) return decoded;
  }

  return candidates[0];
}

function isValidJson(text) {
  if (!text) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function decodeHtmlEntities(str) {
  if (!str || typeof str !== "string") return str;
  const textarea = document.createElement("textarea");
  textarea.innerHTML = str;
  return textarea.value;
}


// Minimal entity decoder (enough for common escapes like &quot; &amp; etc.)
function decodeHtmlEntities(str) {
  if (!str || typeof str !== "string") return str;
  const textarea = document.createElement("textarea");
  textarea.innerHTML = str;
  return textarea.value;
}


// Return excluded_paths array if present in known locations
function getExcludedPathsArray(obj) {
  if (!obj || typeof obj !== "object") return null;

  // Common Weglot embed shape:
  // { settings: { excluded_paths: [...] } }
  if (obj.settings && Array.isArray(obj.settings.excluded_paths)) {
    return obj.settings.excluded_paths;
  }

  // Alternate:
  if (Array.isArray(obj.excluded_paths)) {
    return obj.excluded_paths;
  }

  // Sometimes nested under custom_settings/settings/settings etc.
  // Add a couple of safe checks:
  if (obj.settings?.custom_settings?.excluded_paths && Array.isArray(obj.settings.custom_settings.excluded_paths)) {
    return obj.settings.custom_settings.excluded_paths;
  }

  return null;
}

// Convert Weglot excluded_paths entries to our internal row format.
// Weglot uses uppercase types like CONTAIN; we map them to the UI types.
function normalizeExcludedPaths(entries) {
  const mapType = (t) => {
    const type = (t || "").toString().trim().toUpperCase();
    switch (type) {
      case "START_WITH": return "Starts with";
      case "NOT_START_WITH": return "Does not start with";
      case "END_WITH": return "Ends with";
      case "NOT_END_WITH": return "Does not end with";
      case "EXACT": return "Is exactly";
      case "NOT_EXACT": return "Is not exactly";
      case "CONTAIN": return "Contains";
      case "NOT_CONTAIN": return "Does not contain";
      case "REGEX": return "Matches regex";
      default: return t || ""; // keep original if unknown
    }
  };

  return (entries || [])
    .filter(e => e && typeof e === "object")
    .map((e) => ({
      id: e.id ?? "",
      type: mapType(e.type),
      value: (e.value ?? "").toString(),
      // your CSV uses 'languages'; Weglot JSON often uses 'excluded_languages'
      languages: Array.isArray(e.excluded_languages) ? e.excluded_languages.join(",") : (e.languages ?? ""),
      exclusion_behavior: e.exclusion_behavior ?? "",
      language_button_displayed: e.language_button_displayed ?? ""
    }));
}


    const csvInput = document.getElementById("csvInput");
    const urlInput = document.getElementById("urlInput");
    const delimiterSelect = document.getElementById("delimiter");
    const runButton = document.getElementById("runButton");
    const statusEl = document.getElementById("status");
    const resultsEl = document.getElementById("results");
    const resultsBody = document.getElementById("resultsBody");
    const noMatchesEl = document.getElementById("noMatches");
    const tableWrapperEl = document.getElementById("tableWrapper");
    const matchCountBadge = document.getElementById("matchCountBadge");

    function setStatus(message, isError = false) {
      statusEl.textContent = message;
      statusEl.className = "status" + (isError ? " error" : "");
    }

    function clearResults() {
      resultsBody.innerHTML = "";
      noMatchesEl.style.display = "none";
      tableWrapperEl.style.display = "none";
      matchCountBadge.textContent = "0 matches";
      resultsEl.style.display = "none";
    }

    // Very simple CSV parser (no dependencies, no advanced quoting support)
    function parseCsv(text, delimiter) {
      const lines = text.split(/\r?\n/).filter(line => line.trim() !== "");
      if (lines.length === 0) {
        return { headers: [], rows: [] };
      }

      const headers = lines[0].split(delimiter).map(h => h.trim());
      const rows = lines.slice(1).map(line => {
        const cols = line.split(delimiter);
        const obj = {};
        headers.forEach((h, i) => {
          obj[h] = (cols[i] || "").trim();
        });
        return obj;
      });

      return { headers, rows };
    }

    // Extract slug from input (URL or slug)
    function getSlugFromInput(raw) {
      const trimmed = (raw || "").trim();
      if (!trimmed) return "";

      // If it's a full URL, extract pathname
      if (/^https?:\/\//i.test(trimmed)) {
        try {
          const u = new URL(trimmed);
          return u.pathname || "/";
        } catch (e) {
          return trimmed; // fallback: use as-is
        }
      }
      // Assume it's already a path
      return trimmed;
    }

    // Apply Weglot-style rule to slug
    function ruleMatchesSlug(row, slug) {
      const type = (row.type || "").trim().toLowerCase();
      const value = (row.value || "").trim();

      if (!value || !slug) return false;

      switch (type) {
        case "starts with":
          return slug.startsWith(value);

        case "does not start with":
          return !slug.startsWith(value);

        case "ends with":
          return slug.endsWith(value);

        case "does not end with":
          return !slug.endsWith(value);

        case "is exactly":
          return slug === value;

        case "is not exactly":
          return slug !== value;

        case "contains":
          return slug.includes(value);

        case "does not contain":
          return !slug.includes(value);

        case "matches regex":
          try {
            const re = new RegExp(value);
            return re.test(slug);
          } catch (e) {
            console.warn("Invalid regex in rule:", value, e);
            return false;
          }

        default:
          // Fallback: behave like "Contains" if type is unknown
          return slug.includes(value);
      }
    }

    runButton.addEventListener("click", () => {
  clearResults();

  const urlRaw = (urlInput.value || "").trim();
  const delimiter = delimiterSelect.value;
  const mode = rulesSourceEl.value;

  if (!urlRaw) {
    setStatus("Please enter a URL or slug to test.", true);
    return;
  }

  const slug = getSlugFromInput(urlRaw);

  // Function that continues once we have rows
  const proceedWithRows = (rows) => {
    if (!rows || !rows.length) {
      setStatus("No exclusion rules found.", true);
      return;
    }

    setStatus(`Loaded ${rows.length} rules. Searching for matches...`);

    const matches = rows.filter(row => ruleMatchesSlug(row, slug));

    resultsEl.style.display = "block";
    matchCountBadge.textContent =
      matches.length === 1 ? "1 match" : `${matches.length} matches`;

    if (matches.length === 0) {
      noMatchesEl.style.display = "block";
      tableWrapperEl.style.display = "none";
      setStatus("Done. No rules match this slug.", false);
      return;
    }

    // Render
    resultsBody.innerHTML = "";
    matches.forEach(row => {
      const tr = document.createElement("tr");
      ["id","type","value","languages","exclusion_behavior"].forEach((k) => {
        const td = document.createElement("td");
        td.textContent = row[k] || "";
        tr.appendChild(td);
      });
      resultsBody.appendChild(tr);
    });

    noMatchesEl.style.display = "none";
    tableWrapperEl.style.display = "block";
    setStatus(`Done. Found ${matches.length} matching rule${matches.length !== 1 ? "s" : ""}.`);
  };

  if (mode === "csv") {
    const file = csvInput.files[0];
    if (!file) {
      setStatus("Please select a CSV file first.", true);
      return;
    }

    setStatus("Reading CSV file...");
    runButton.disabled = true;

    const reader = new FileReader();
    reader.onload = function (e) {
      runButton.disabled = false;
      const text = e.target.result || "";
      const parsed = parseCsv(text, delimiter);
      proceedWithRows(parsed.rows || []);
    };
    reader.onerror = function () {
      runButton.disabled = false;
      setStatus("Failed to read the CSV file.", true);
    };
    reader.readAsText(file);

  } else {
    // JSON / HTML mode
    const raw = (jsonInputEl.value || "").trim();
    if (!raw) {
      setStatus("Please paste the page source or JSON first.", true);
      return;
    }

    setStatus("Parsing JSON and extracting excluded_paths...");
    try {
      const jsonText = jsonIsHtmlEl.checked ? extractJsonFromHtml(raw) : raw;
      const obj = JSON.parse(jsonText);

      const excluded = getExcludedPathsArray(obj);
      if (!excluded) {
        setStatus("Could not find an excluded_paths array in the provided JSON.", true);
        return;
      }

      const rows = normalizeExcludedPaths(excluded);
      proceedWithRows(rows);

    } catch (err) {
      console.error(err);
      setStatus("Failed to parse JSON. Make sure you pasted valid JSON or full HTML containing a JSON <script> block.", true);
    }
  }
});