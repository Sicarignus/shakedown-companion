import type { JSXElement } from "solid-js";

const TAG_CLASSES: Record<string, string> = {
    attention: "font-semibold text-neutral-50",
    b: "font-semibold text-neutral-50",
    gold: "font-semibold text-amber-300",
    passive: "font-bold uppercase tracking-wide text-[11px] text-amber-300",
    spellpassive: "font-bold uppercase tracking-wide text-[11px] text-amber-300",
    titleleft: "font-bold uppercase tracking-wide text-[11px] text-amber-300",
    active: "font-bold uppercase tracking-wide text-[11px] text-sky-300",
    titleright: "font-bold uppercase tracking-wide text-[11px] text-sky-300",
    unique: "font-semibold text-amber-200",
    magicdamage: "font-medium text-sky-300",
    scaleap: "font-medium text-sky-300",
    scalemana: "font-medium text-sky-300",
    physicaldamage: "font-medium text-orange-300",
    scalead: "font-medium text-orange-300",
    scalelethality: "font-medium text-orange-300",
    scalecrit: "font-medium text-orange-300",
    armorpen: "font-medium text-orange-300",
    onhit: "font-medium text-orange-300",
    attackspeed: "font-medium text-orange-300",
    truedamage: "font-semibold text-neutral-100",
    healing: "font-medium text-emerald-300",
    health: "font-medium text-emerald-300",
    scalehealth: "font-medium text-emerald-300",
    lifesteal: "font-medium text-emerald-300",
    omnivamp: "font-medium text-emerald-300",
    statgood: "font-medium text-emerald-300",
    shield: "font-medium text-cyan-200",
    scalearmor: "font-medium text-cyan-200",
    scalemr: "font-medium text-cyan-200",
    speed: "font-medium text-amber-200",
    ms: "font-medium text-amber-200",
    status: "font-medium text-rose-300",
    danger: "font-medium text-rose-300",
    keyword: "font-semibold text-violet-300",
    keywordmajor: "font-semibold text-violet-300",
    keywordname: "font-semibold text-violet-300",
    keywordstealth: "font-semibold text-violet-300",
    spellname: "font-semibold text-violet-300",
    buffedstat: "font-semibold text-violet-300",
    rules: "italic text-neutral-400",
    flavortext: "italic text-neutral-400",
    ornnbonus: "italic text-amber-200/90",
    i: "italic text-neutral-400",
};

type ParsedToken =
    | { kind: "break" }
    | { kind: "span"; text: string; className: string };

function decodeHtmlEntities(input: string) {
    return input
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, "\"")
        .replace(/&#39;|&apos;/gi, "'");
}

function classNameForStack(stack: readonly string[]) {
    const classes: string[] = [];
    for (const tag of stack) {
        const cls = TAG_CLASSES[tag];
        if (cls) classes.push(cls);
    }
    return classes.join(" ");
}

function tokenizeDDragonMarkup(raw: string) {
    const cleaned = decodeHtmlEntities(raw.replace(/\{\{[^}]*\}\}/g, ""));
    const regex = /<(\/?)([a-zA-Z0-9_-]+)(?:\s+[^>]*)?>/g;
    const stack: string[] = [];
    const tokens: ParsedToken[] = [];

    const pushBreak = () => {
        const len = tokens.length;
        if (len === 0) return;
        const prev = tokens[len - 1];
        const prev2 = len >= 2 ? tokens[len - 2] : undefined;
        if (prev?.kind === "break" && prev2?.kind === "break") return;
        tokens.push({ kind: "break" });
    };

    const pushText = (rawText: string) => {
        if (!rawText) return;
        const normalized = rawText.replace(/\r?\n/g, " ");
        if (!normalized.trim() && tokens[tokens.length - 1]?.kind === "break") {
            return;
        }
        tokens.push({
            kind: "span",
            text: normalized,
            className: classNameForStack(stack),
        });
    };

    let lastIndex = 0;
    for (const match of cleaned.matchAll(regex)) {
        const index = match.index ?? 0;
        if (index > lastIndex) {
            pushText(cleaned.slice(lastIndex, index));
        }

        const isClosing = match[1] === "/";
        const tag = (match[2] ?? "").toLowerCase();

        if (tag === "br" || tag === "hr") {
            pushBreak();
        } else if (tag === "li") {
            if (!isClosing) {
                if (tokens.length > 0 && tokens[tokens.length - 1]?.kind !== "break") {
                    tokens.push({ kind: "break" });
                }
                tokens.push({
                    kind: "span",
                    text: "\u2022 ",
                    className: "text-neutral-400",
                });
            }
        } else if (tag === "stats" || tag === "maintext") {
            // Structural wrappers; ignore tag itself
        } else if (isClosing) {
            const idx = stack.lastIndexOf(tag);
            if (idx !== -1) {
                stack.splice(idx, stack.length - idx);
            }
        } else {
            stack.push(tag);
        }

        lastIndex = index + match[0].length;
    }

    if (lastIndex < cleaned.length) {
        pushText(cleaned.slice(lastIndex));
    }

    while (tokens.length > 0 && tokens[tokens.length - 1]?.kind === "break") {
        tokens.pop();
    }

    return tokens;
}

export function renderDDragonMarkup(raw: string | undefined): JSXElement {
    if (!raw?.trim()) return null;
    const tokens = tokenizeDDragonMarkup(raw);
    return tokens.map((token) =>
        token.kind === "break" ? (
            <br />
        ) : token.className ? (
            <span class={token.className}>{token.text}</span>
        ) : (
            token.text
        ),
    );
}

export function splitItemStatsAndBody(rawDescription: string | undefined) {
    if (!rawDescription?.trim()) {
        return { statsHtml: "", bodyHtml: "" };
    }
    const statsMatch = rawDescription.match(/<stats>([\s\S]*?)<\/stats>/i);
    const statsHtml = statsMatch?.[1]?.trim() ?? "";
    const bodyHtml = rawDescription
        .replace(/<stats>[\s\S]*?<\/stats>/gi, "")
        .replace(/^(?:\s*<br\s*\/?>\s*)+/gi, "")
        .trim();

    return { statsHtml, bodyHtml };
}
