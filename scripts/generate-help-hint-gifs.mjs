import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const outputDir = resolve("src/assets/help");
const captureDir = mkdtempSync(join(tmpdir(), "reduxshare-answer-widget-"));
const accent = "#9cb9f6";
const white = "#f6f7fb";
const frameCount = 120;

function text(x, y, value, size = 9, color = white, weight = 400) {
  return `<text x="${x}" y="${y}" fill="${color}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${weight}">${value}</text>`;
}

function cursor(x, y, opacity = 1) {
  return `<g opacity="${opacity}" transform="translate(${x} ${y})"><circle r="8" fill="#fff" fill-opacity=".13"/><path d="M-2-7v13l4-4 3 5 2-1-3-5h5z" fill="#fff" stroke="#222" stroke-width="1.2" stroke-linejoin="round"/></g>`;
}

function svg(content) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">${content}</svg>`;
}

function moodle(content) {
  return svg(`<rect width="320" height="180" fill="#f7f7f7"/><rect width="320" height="28" fill="#fff"/><path d="M0 27.5h320" stroke="#d9d9d9"/><circle cx="17" cy="14" r="8" fill="#f98012"/><path d="M17 8v12m-6-6h12" stroke="#fff" stroke-width="1.6"/>${text(31, 17, "Mount Orange", 8, "#343a40", 600)}${text(233, 17, "Dashboard  Courses", 7, "#495057")}
    <rect y="28" width="320" height="18" fill="#e87516"/>${text(12, 40, "Course  /  Quiz  /  Attempt", 7, "#fff", 600)}${content}`);
}

function question({ selected = -1, focused = false, cursorAt = null } = {}) {
  const top = 56;
  const answers = [
    "63 percent of the time.",
    "23 percent of the time.",
    "between 10 and 20 percent of the time.",
    "47 percent of the time.",
  ];
  return `<rect x="12" y="${top}" width="296" height="112" rx="2" fill="#fff" stroke="#d6d6d6"/>
    <rect x="12" y="${top}" width="57" height="112" fill="#f7f7f7"/><path d="M69 ${top}v112" stroke="#e3e3e3"/>
    ${text(20, top + 17, "Question", 7, "#343a40", 600)}${text(20, top + 30, "1", 8, "#343a40", 600)}${text(20, top + 46, "Not yet", 6, "#666")}${text(20, top + 54, "answered", 6, "#666")}
    ${text(79, top + 18, "Research from Harvard shows the mind wanders,", 7, "#222", 500)}${text(79, top + 28, "on average.....", 7, "#222", 500)}
    ${answers.map((label, index) => `<rect x="77" y="${top + 37 + index * 17}" width="220" height="16" rx="2" fill="${selected === index ? "#eaf4fb" : index % 2 ? "#fafafa" : "#fff"}"/><circle cx="87" cy="${top + 45 + index * 17}" r="4" fill="#fff" stroke="${selected === index ? "#087cbd" : "#707070"}"/><circle cx="87" cy="${top + 45 + index * 17}" r="2" fill="${selected === index ? "#087cbd" : "#fff"}"/>${text(97, top + 48 + index * 17, label, 6.5, "#343a40")}`).join("")}
    ${focused ? `<rect x="74" y="${top + 33}" width="226" height="21" rx="3" fill="none" stroke="#087cbd" stroke-opacity=".6"/>` : ""}
    ${cursorAt ? cursor(cursorAt[0], cursorAt[1], 0.9) : ""}`;
}

function shortAnswerQuestion(value = "", focused = false, caret = true) {
  const top = 56;
  const visible = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const caretX = 93 + Math.min(value.length, 15) * 3.5;
  return `<rect x="12" y="${top}" width="296" height="112" rx="2" fill="#fff" stroke="#d6d6d6"/><rect x="12" y="${top}" width="57" height="112" fill="#f7f7f7"/><path d="M69 ${top}v112" stroke="#e3e3e3"/>
    ${text(20, top + 17, "Question", 7, "#343a40", 600)}${text(20, top + 30, "2", 8, "#343a40", 600)}${text(20, top + 46, "Not yet", 6, "#666")}${text(20, top + 54, "answered", 6, "#666")}
    ${text(79, top + 19, "Who is the leader of USSR in 1940?", 7, "#222", 500)}
    <rect x="79" y="${top + 33}" width="208" height="25" rx="2" fill="#fff" stroke="${focused ? "#087cbd" : "#8f959a"}" stroke-width="${focused ? 1.4 : 0.8}"/><text x="86" y="${top + 49}" fill="#343a40" font-family="Arial,sans-serif" font-size="7">${visible}</text>${caret && focused && value.length < 16 ? `<path d="M${caretX} ${top + 39}v12" stroke="#343a40" stroke-width=".8"/>` : ""}
    ${focused ? `<rect x="77" y="${top + 31}" width="212" height="29" rx="3" fill="none" stroke="#087cbd" stroke-opacity=".45"/>` : ""}`;
}

function rWidget(x, y, progress = 0, active = false) {
  return `<text x="${x}" y="${y}" fill="${accent}" stroke="#000" stroke-width="1.7" paint-order="stroke" font-family="Arial,sans-serif" font-size="18" font-weight="800">R</text>${progress > 0 ? `<rect x="${x - 1}" y="${y + 3}" width="20" height="4" rx="2" fill="#00000061" stroke="#ffffff38"/><rect x="${x}" y="${y + 4}" width="${18 * progress}" height="2" rx="1" fill="${accent}"/>` : ""}${active ? `<circle cx="${x + 8}" cy="${y - 8}" r="10" fill="none" stroke="${accent}" stroke-opacity=".7"/>` : ""}`;
}

function autoSelectTimer(progress) {
  const seconds = Math.max(0, 4 - progress * 4).toFixed(1);
  return `<g><rect x="237" y="59" width="57" height="16" rx="4" fill="#000" stroke="#252525"/><circle cx="246" cy="67" r="4" fill="none" stroke="${accent}" stroke-width="1"/><path d="M246 64v3l2 1m-4-7h4" fill="none" stroke="${accent}" stroke-width=".8" stroke-linecap="round"/><text x="253" y="70" fill="#f6f7fb" font-family="Inter,Arial,sans-serif" font-size="7" font-weight="600">${seconds} s</text></g>`;
}

const scenes = {
  autoselectAvg: (p) =>
    moodle(`${question({ selected: p > 0.92 ? 0 : -1 })}
    ${autoSelectTimer(p)}${rWidget(279, 91, p, p > 0.92)}
    ${p > 0.92 ? `<path d="M254 103q18-3 24 7" fill="none" stroke="${accent}" stroke-width="1.2" stroke-dasharray="2 2"/>` : ""}`),
  human: (p) => {
    const answer = "Joseph Stalin";
    const typed = p < 0.5 ? answer.slice(0, Math.floor((p / 0.5) * answer.length)) : answer;
    return moodle(`${shortAnswerQuestion(typed, p > 0.2, p < 0.78)}${rWidget(279, 77, Math.min(1, p * 1.15), p > 0.9)}
      ${p > 0.24 && p < 0.8 ? `<path d="M257 122q9 7 9 15" fill="none" stroke="#087cbd" stroke-width=".8" stroke-dasharray="2 2"/>` : ""}`);
  },
  attemptStatusPanel: (p) => moodle(`${question({ selected: p > 0.48 ? 0 : -1 })}`),
  hotkey: (p) =>
    moodle(`${question({ selected: -1 })}
    ${p >= 0.16 && p < 0.58 ? rWidget(279, 91, 0, true) : ""}
    ${(p > 0.07 && p < 0.18) || (p > 0.48 && p < 0.59) ? `<rect x="261" y="94" width="24" height="22" rx="3" fill="#fff" stroke="#8f959a"/><rect x="263" y="96" width="20" height="17" rx="2" fill="${(p > 0.1 && p < 0.15) || (p > 0.51 && p < 0.56) ? accent : "#f4f4f4"}"/>${text(270, 108, "R", 9, "#343a40", 600)}` : ""}`),
};

mkdirSync(outputDir, { recursive: true });

const capture = spawnSync("python3", [resolve("scripts/capture-answer-widget.py"), captureDir], {
  encoding: "utf8",
});
if (capture.status !== 0) throw new Error(capture.stderr || "Source widget capture failed");
const panelCapture = spawnSync(
  "python3",
  [resolve("scripts/capture-attempt-status-panel.py"), captureDir],
  {
    encoding: "utf8",
  },
);
if (panelCapture.status !== 0)
  throw new Error(panelCapture.stderr || "Source status panel capture failed");

try {
  for (const [id, render] of Object.entries(scenes)) {
    const frameDir = mkdtempSync(join(tmpdir(), `reduxshare-${id}-`));

    try {
      for (let index = 0; index < frameCount; index += 1) {
        const frameName = `frame-${String(index).padStart(3, "0")}`;
        const svgPath = join(frameDir, `${frameName}.svg`);
        const pngPath = join(frameDir, `${frameName}.png`);
        writeFileSync(svgPath, render(index / (frameCount - 1)));
        const rasterize = spawnSync(
          "rsvg-convert",
          ["-w", "640", "-h", "360", "-o", pngPath, svgPath],
          { encoding: "utf8" },
        );
        if (rasterize.status !== 0)
          throw new Error(rasterize.stderr || `rsvg-convert failed for ${id}`);
        if (id === "attemptStatusPanel") {
          const resized = spawnSync(
            "magick",
            [
              join(captureDir, `panel-${String(index).padStart(3, "0")}.png`),
              "-resize",
              "236x296",
              join(captureDir, `panel-${String(index).padStart(3, "0")}-scaled.png`),
            ],
            { encoding: "utf8" },
          );
          if (resized.status !== 0)
            throw new Error(resized.stderr || "Source status panel resize failed");
          const overlay = spawnSync(
            "magick",
            [
              pngPath,
              join(captureDir, `panel-${String(index).padStart(3, "0")}-scaled.png`),
              "-geometry",
              "+380+32",
              "-composite",
              pngPath,
            ],
            { encoding: "utf8" },
          );
          if (overlay.status !== 0)
            throw new Error(overlay.stderr || "Source status panel composition failed");
        }
      }

      const video = spawnSync(
        "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-framerate",
          "30",
          "-i",
          join(frameDir, "frame-%03d.png"),
          "-frames:v",
          String(frameCount),
          "-an",
          "-c:v",
          "libvpx-vp9",
          "-crf",
          "20",
          "-b:v",
          "0",
          "-deadline",
          "good",
          "-cpu-used",
          "4",
          "-row-mt",
          "1",
          "-pix_fmt",
          "yuv420p",
          join(outputDir, `${id}.webm`),
        ],
        { encoding: "utf8" },
      );
      if (video.status !== 0) throw new Error(video.stderr || `ffmpeg failed for ${id}`);

      const poster = spawnSync(
        "magick",
        [join(frameDir, "frame-000.png"), "-quality", "90", join(outputDir, `${id}.webp`)],
        { encoding: "utf8" },
      );
      if (poster.status !== 0)
        throw new Error(poster.stderr || `magick poster generation failed for ${id}`);
    } finally {
      rmSync(frameDir, { recursive: true, force: true });
    }
  }
} finally {
  rmSync(captureDir, { recursive: true, force: true });
}
