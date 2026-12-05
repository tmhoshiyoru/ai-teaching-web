const navGroups = [
  {
    "label": "打開想像",
    "items": [
      [
        "showcase",
        "示範作品區",
        "pages/showcase.html"
      ],
      [
        "student-work",
        "學生作品",
        "pages/student-work.html"
      ]
    ]
  },
  {
    "label": "認識網頁與教學設計",
    "items": [
      [
        "web-basics",
        "認識網頁元素",
        "pages/web-basics.html"
      ],
      [
        "design",
        "教學需求設計",
        "pages/design.html"
      ],
      [
        "interaction-design",
        "互動與遊戲式學習",
        "pages/interaction-design.html"
      ]
    ]
  },
  {
    "label": "動手製作教材",
    "items": [
      [
        "prompting",
        "和 AI 對話與修正",
        "pages/prompting.html"
      ],
      [
        "practice",
        "入門實作",
        "pages/practice.html"
      ]
    ]
  },
  {
    "label": "讓教材走進課堂",
    "items": [
      [
        "reuse",
        "測試、保存與重用",
        "pages/reuse.html"
      ],
      [
        "google-sites",
        "發布到 Google Sites",
        "pages/google-sites.html"
      ],
      [
        "github",
        "GitHub 備援教材",
        "pages/github.html"
      ]
    ]
  },
  {
    "label": "經驗分享與延伸",
    "items": [
      [
        "my-workflow",
        "我的 AI 協作開發經驗",
        "pages/my-workflow.html"
      ],
      [
        "extensions",
        "進階應用與 AI 工具",
        "pages/extensions.html"
      ]
    ]
  }
];

const nav = document.querySelector("#site-nav");
const currentPage = document.body.dataset.page || "home";
const pagePrefix = currentPage === "home" ? "" : "../";
const navIcon = id => `<span class="nav-icon" aria-hidden="true"><img src="${pagePrefix}assets/nav-icons/${id}.svg" width="22" height="22" alt=""></span>`;
const homeItem = `<a class="nav-link" href="${pagePrefix}index.html" data-page-link="home">${navIcon("home")}<span>課程首頁</span></a>`;
if (nav) {
  nav.innerHTML = homeItem + navGroups.map(group => `<div class="nav-group-label">${group.label}</div>${group.items.map(([id, label, href]) => `<a class="nav-link" href="${pagePrefix}${href}" data-page-link="${id}">${navIcon(id)}<span>${label}</span></a>`).join("")}`).join("");
  const currentLink = nav.querySelector(`[data-page-link="${currentPage}"]`);
  if (currentLink) currentLink.setAttribute("aria-current", "page");
  if (currentPage === "home") nav.querySelector('[data-page-link="home"]').setAttribute("aria-current", "page");
}

const lessonOrder = navGroups.flatMap(group => group.items);
const lessonIndex = lessonOrder.findIndex(([id]) => id === currentPage);
const lessonNav = document.querySelector(".lesson-nav");
if (lessonNav && lessonIndex >= 0) {
  const previous = lessonIndex > 0 ? lessonOrder[lessonIndex - 1] : ["home", "課程首頁", "index.html"];
  const next = lessonOrder[lessonIndex + 1];
  const lessonHref = entry => entry[0] === "home" ? "../index.html" : entry[2].replace(/^pages\//, "");
  lessonNav.innerHTML = `<a href="${lessonHref(previous)}"><small>上一站</small>${previous[1]}</a>${next ? `<a class="next" href="${lessonHref(next)}"><small>下一站</small>${next[1]}</a>` : `<a class="next" href="../index.html"><small>完成課程</small>回課程首頁</a>`}`;
}

const menuButton = document.querySelector("#menu-toggle");

const webLab = document.querySelector("#web-lab");
if (webLab) {
  const controls = ["text", "style", "action", "preview", "title", "button", "result"];
  const [textInput, styleInput, actionInput, preview, title, button, result] =
    controls.map(name => document.getElementById("lab-" + name));
  const offers = ["全單八折：200 × 0.8 ＝ 160 元", "第二件半價：100 ＋ 50 ＝ 150 元"];
  const conclusion = "第二件半價少付 10 元。";
  let shown = 0;
  textInput.addEventListener("input", () => {
    title.textContent = textInput.value.trim() || textInput.defaultValue;
  });
  styleInput.addEventListener("change", () => {
    preview.classList.toggle("web-lab-stage", styleInput.value === "stage");
  });
  function renderOffers() {
    const lines = offers.slice(0, shown);
    if (shown === offers.length) lines.push(conclusion);
    result.replaceChildren(...lines.map(line => {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      return paragraph;
    }));
    button.textContent = shown === offers.length ? "收起結果"
      : actionInput.value === "together" ? "顯示比較結果"
      : shown ? "顯示第二件半價" : "顯示全單八折";
  }
  actionInput.addEventListener("change", () => {
    shown = 0;
    renderOffers();
  });
  button.addEventListener("click", () => {
    shown = shown === offers.length ? 0
      : actionInput.value === "step" ? shown + 1 : offers.length;
    renderOffers();
  });
}
if (window.matchMedia("(max-width: 820px)").matches) {
  document.body.classList.add("sidebar-collapsed");
  menuButton?.setAttribute("aria-expanded", "false");
}
menuButton?.addEventListener("click", () => {
  const collapsed = document.body.classList.toggle("sidebar-collapsed");
  menuButton.setAttribute("aria-expanded", String(!collapsed));
});

document.querySelectorAll("[data-prompt-builder]").forEach(form => {
  form.querySelector("[data-fill-example]")?.addEventListener("click", () => {
    form.querySelectorAll("[data-example]").forEach(field => {
      field.value = field.dataset.example;
    });
    const output = document.getElementById(form.dataset.output);
    if (output) output.textContent = "";
    const copyButton = document.querySelector(`[data-copy-target="${form.dataset.output}"]`);
    const copyStatus = document.getElementById(copyButton?.dataset.copyStatus || "");
    if (copyStatus) copyStatus.textContent = "";
    const status = form.querySelector("[data-form-status]");
    if (status) status.textContent = "已帶入範例，可先修改再產生提示詞。";
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const fields = [...form.querySelectorAll("[data-prompt-label]")];
    const answers = fields.map(field => [field.dataset.promptLabel, field.value.trim() || "（請補上）"]);
    const prompt = `請先根據以下教學需求，提出 3 種不同的互動教材構想。先不要撰寫程式碼。每種構想請說明：學生要做什麼、操作後會看到什麼變化、這個變化如何幫助理解知識，以及可能的學科正確性風險。請避免把分數、排行榜或裝飾性遊戲元素當成主要動機。\n\n${answers.map(([label, value]) => `${label}：${value}`).join("\n")}\n\nAI 僅作為開發工具。教材執行時不得呼叫 Gemini 或其他生成式 AI 服務，不得要求 API 金鑰，不得依賴 Canvas 專屬執行環境。下載完整 HTML 後，應能在一般瀏覽器直接操作。`;
    const output = document.getElementById(form.dataset.output);
    if (output) output.textContent = prompt;
    const status = form.querySelector("[data-form-status]");
    if (status) status.textContent = "整理好了，複製後貼到 Gemini，先請它提構想。";
  });
});

document.querySelectorAll("[data-copy-target]").forEach(button => {
  button.addEventListener("click", async () => {
    const target = document.getElementById(button.dataset.copyTarget);
    const status = document.getElementById(button.dataset.copyStatus || "");
    if (!target) return;
    const value = "value" in target ? target.value : target.textContent;
    try {
      await navigator.clipboard.writeText(value);
      if (status) status.textContent = "已複製，可以貼到 Gemini。";
    } catch {
      target.focus();
      if (target.select) target.select();
      else {
        const range = document.createRange();
        range.selectNodeContents(target);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
      }
      if (status) status.textContent = "請按 Ctrl+C 複製選取內容。";
    }
  });
});
