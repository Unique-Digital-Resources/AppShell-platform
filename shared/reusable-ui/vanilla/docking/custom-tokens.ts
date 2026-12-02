/**
 * Reusable UI (vanilla) — Theme CUSTOM TOKENS (element-scoped CSS overrides)
 * ============================================================================
 * The theme editor's element-INSPECT system persists "custom tokens": one
 * token = a CSS declaration (`selector { prop: value }`) the user picked by
 * selecting a live component (or one of its inner parts) in the previews and
 * choosing a CSS property to customize. Tokens are stored PER THEME + MODE
 * (exactly like the token overrides) and applied to the DOCUMENT through one
 * dedicated `<style data-appshell="custom-tokens">` element, so a customized
 * component part re-skins EVERYWHERE the shared classes render — this page,
 * the components gallery and every application — with zero mechanism
 * changes.
 *
 * `applyThemeToDocument` calls {@link applyCustomTokensToDocument} on every
 * theme/mode/token change, keeping the style element in sync with the
 * persisted set of the ACTIVE theme + mode.
 *
 * Architecture position: shared/reusable-ui (Theme Engine / custom tokens).
 * Spec: docs/02-formal-architecture-specification.md §15.1 (Theme System).
 */

/** The mode bucket key — an open string: the builtin "dark"/"light" plus
 *  any USER-DEFINED mode id (the persisted JSON shape is unchanged — a
 *  `Record<modeId, ThemeCustomToken[]>`). */
export type CustomTokenMode = string;

/** One persisted custom token — an element-scoped CSS override. */
export interface ThemeCustomToken {
  readonly id: string;
  /** Human label (the inspected element's short description + the prop). */
  readonly label: string;
  /** CSS class selector the declaration targets (`.setting-toggle-knob`). */
  readonly selector: string;
  /** The CSS property (`background-color`). */
  readonly prop: string;
  /** The raw CSS value (`#ff5500`). */
  readonly value: string;
}

/** Per-mode custom-token buckets keyed by mode id (dark edits never bleed
 *  into light — and neither into any user-defined mode). */
export type CustomTokenSet = Record<string, ThemeCustomToken[]>;

/** The definition a page passes when adding a token. */
export interface CustomTokenDraft {
  selector: string;
  prop: string;
  value: string;
  label?: string;
}

/* ------------------------------------------------------------------ */
/* Persistence (localStorage, same discipline as the token overrides) */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "appshell:ui.theme_custom_tokens";
const STYLE_MARKER = "custom-tokens";
const STYLE_MARKER_ATTR = "data-appshell";

type CustomTokenMap = Record<string, CustomTokenSet>;

function readMap(): CustomTokenMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: CustomTokenMap = {};
    const clean = (list: unknown): ThemeCustomToken[] =>
      Array.isArray(list)
        ? list.filter(
            (t): t is ThemeCustomToken =>
              !!t &&
              typeof t === "object" &&
              typeof (t as ThemeCustomToken).id === "string" &&
              typeof (t as ThemeCustomToken).selector === "string" &&
              typeof (t as ThemeCustomToken).prop === "string" &&
              typeof (t as ThemeCustomToken).value === "string",
          )
        : [];
    for (const [themeId, set] of Object.entries(parsed)) {
      if (!set || typeof set !== "object") continue;
      // mode-keyed buckets — ANY mode id (builtin or user-defined) is valid
      const buckets: CustomTokenSet = {};
      for (const [mode, list] of Object.entries(set)) {
        const tokens = clean(list);
        if (tokens.length > 0) buckets[mode] = tokens;
      }
      if (Object.keys(buckets).length > 0) out[themeId] = buckets;
    }
    return out;
  } catch {
    return {};
  }
}

function writeMap(map: CustomTokenMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable — custom tokens stay session-scoped */
  }
}

/** The persisted tokens of one theme + mode (a defensive copy). */
export function customTokensFor(themeId: string, mode: CustomTokenMode): ThemeCustomToken[] {
  const set = readMap()[themeId];
  return set ? [...(set[mode] ?? [])] : [];
}

/** Adds one token (or updates the same selector+prop pair). Returns the id. */
export function addCustomToken(themeId: string, mode: CustomTokenMode, draft: CustomTokenDraft): string {
  const map = readMap();
  const set = map[themeId] ?? {};
  const list = set[mode] ?? [];
  const existing = list.find((t) => t.selector === draft.selector && t.prop === draft.prop);
  const id = existing?.id ?? `ct-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
  const label =
    draft.label ??
    `${draft.selector} · ${draft.prop}`.replace(/^\./, "").replace(/\./g, " ").replace(/-/g, " ");
  const token: ThemeCustomToken = { id, label, selector: draft.selector, prop: draft.prop, value: draft.value };
  if (existing) {
    list[list.indexOf(existing)] = token;
  } else {
    list.push(token);
  }
  set[mode] = list;
  map[themeId] = set;
  writeMap(map);
  return id;
}

/** Edits one token's value. */
export function setCustomTokenValue(themeId: string, mode: CustomTokenMode, id: string, value: string): void {
  const map = readMap();
  const list = map[themeId]?.[mode];
  if (!list) return;
  const token = list.find((t) => t.id === id);
  if (!token) return;
  list[list.indexOf(token)] = { ...token, value };
  writeMap(map);
}

/** Removes one token. */
export function resetCustomToken(themeId: string, mode: CustomTokenMode, id: string): void {
  const map = readMap();
  const set = map[themeId];
  if (!set) return;
  set[mode] = (set[mode] ?? []).filter((t) => t.id !== id);
  map[themeId] = set;
  writeMap(map);
}

/* ------------------------------------------------------------------ */
/* Document application (ONE style element, kept in sync)              */
/* ------------------------------------------------------------------ */

/** Builds the stylesheet text — one rule per token. `!important` keeps the
 *  override on top of state-qualified rules (`.setting-toggle[aria-checked]
 *  .setting-toggle-knob` out-scores a plain class selector). */
export function customTokenCss(tokens: readonly ThemeCustomToken[]): string {
  const lines: string[] = [];
  for (const t of tokens) {
    const selector = t.selector.trim();
    if (!selector || !t.prop.trim() || !t.value.trim()) continue;
    lines.push(`${selector} { ${t.prop}: ${t.value} !important; }`);
  }
  return lines.join("\n");
}

/**
 * Applies the ACTIVE theme + mode's custom tokens to the document: the ONE
 * `<style data-appshell="custom-tokens">` element is created (or emptied and
 * removed when the set is empty). Called by applyThemeToDocument so every
 * page — website and applications — carries the same custom-token layer.
 */
export function applyCustomTokensToDocument(themeId: string, mode: CustomTokenMode): void {
  if (typeof document === "undefined") return;
  const css = customTokenCss(customTokensFor(themeId, mode));
  let style = document.head.querySelector<HTMLStyleElement>(`style[${STYLE_MARKER_ATTR}="${STYLE_MARKER}"]`);
  if (!css) {
    if (style) style.remove();
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.setAttribute(STYLE_MARKER_ATTR, STYLE_MARKER);
    document.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
}
