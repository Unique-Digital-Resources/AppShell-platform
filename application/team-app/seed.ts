/**
 * Team Application — Seed Data
 * ================================
 * The default TEAM document content: a small DIGITAL-ART STUDIO — four
 * roles, six users, three phases, ten tasks (long descriptions — the
 * marquee needs text wider than a card), the two derived TABLES (team
 * members / geo locations) and the GEO state (drill selection + three
 * pinned sites with real region ids from WORLD_REGIONS).
 *
 * Pure data: every state is a plain foundation state object, valid on its
 * own (normalization is idempotent over it). Ids are the counter-issued
 * scheme of each foundation: users "tu{n}", roles "tr{n}", phases "ph{n}",
 * tasks "tk{n}", table columns "tc{n}" / rows "tr{n}", geo locations
 * "gl{n}"; each state's nextId sits above every issued id (the foundations'
 * normalization also raises it defensively).
 *
 * Architecture position: application/team-app (application-specific seed).
 * Spec: docs/02-formal-architecture-specification.md §4.2 (Domain
 * Foundation), §5.4 (Application Composition).
 */

import {
  createGeoState,
  createTableState,
  createTeamTaskState,
  type GeoState,
  type TableState,
  type TeamTaskState,
} from "@shared/domain-foundation";

// ─── Team-task seed ──────────────────────────────────────────────────────────

/** The studio's team: users / roles / phases / tasks. */
export function createDefaultTeamTaskState(): TeamTaskState {
  const state = createTeamTaskState();

  state.roles = [
    { id: "tr1", label: "Digital Art", color: "#e879f9" },
    { id: "tr2", label: "Dev", color: "#38d9a9" },
    { id: "tr3", label: "Management", color: "#ffd43b" },
    { id: "tr4", label: "QA", color: "#ff8787" },
  ];

  state.users = [
    { id: "tu1", name: "Layla Hassan", color: "#ff6b6b", roleIds: ["tr1", "tr3"] },
    { id: "tu2", name: "Omar Farouk", color: "#ffd43b", roleIds: ["tr2"] },
    { id: "tu3", name: "Mariam Ali", color: "#e879f9", roleIds: ["tr1"] },
    { id: "tu4", name: "Yusuf Adeyemi", color: "#63e6be", roleIds: ["tr2", "tr4"] },
    { id: "tu5", name: "Sara Kim", color: "#ffa8a8", roleIds: ["tr3"] },
    { id: "tu6", name: "Diego Torres", color: "#a9e34b", roleIds: ["tr1", "tr2"] },
  ];

  state.phases = [
    { id: "ph1", label: "Concept", color: "#b197fc" },
    { id: "ph2", label: "Production", color: "#63e6be" },
    { id: "ph3", label: "Polish", color: "#ffa8a8" },
  ];

  state.tasks = [
    {
      id: "tk1",
      title: "Key art pass",
      description:
        "Paint the hero key art for the announce beat: silhouette-first thumbnail, a two-tone lighting study, then the full-color render at 4K with the layered PSD delivered to the shared vault. Keep the palette inside the studio style guide so marketing can crop banners safely, and mirror any late composition change back into the moodboard deck.",
      priority: "urgent",
      phaseId: "ph1",
      order: 0,
      startDay: 0,
      endDay: 7,
      assigneeIds: ["tu1", "tu3"],
      color: "#ff8787",
    },
    {
      id: "tk2",
      title: "Moodboard research",
      description:
        "Collect references for the spring capsule: competitor key beats, color scripts, prop photography and three type specimens. Tag everything by mood axis in the reference library, write a one-page summary of the direction the team should avoid, and present the shortlist at Monday's concept review with printed swatches on the wall.",
      priority: "low",
      phaseId: "ph1",
      order: 1,
      startDay: 2,
      endDay: 6,
      assigneeIds: ["tu3"],
      color: "#a9e34b",
    },
    {
      id: "tk3",
      title: "Playtest review",
      description:
        "Run the vertical slice with five external playtesters, capture session footage, and compile the findings into a triaged report: blockers, friction moments, delight quotes. Sit with the art and dev leads afterwards to agree which notes become tasks in the next sprint, and archive the raw footage with time-coded highlights for the retrospective.",
      priority: "high",
      phaseId: "ph1",
      order: 2,
      startDay: 8,
      endDay: 11,
      assigneeIds: ["tu5", "tu4"],
      color: "#ffa8a8",
    },
    {
      id: "tk4",
      title: "UI component port",
      description:
        "Port the twelve remaining HUD components onto the shared design-system tokens: buttons, sliders, tab strips and the inventory grid. Every component must pass the contrast checklist in both appearance modes, keep its keyboard focus ring, and ship with a storybook page so the next port starts from a documented baseline instead of reverse-engineering the old stylesheets.",
      priority: "high",
      phaseId: "ph2",
      order: 0,
      startDay: 10,
      endDay: 18,
      assigneeIds: ["tu6", "tu2"],
      color: "#ffd43b",
    },
    {
      id: "tk5",
      title: "Character rig cleanup",
      description:
        "Rebuild the secondary-motion rig for the two hero characters: detach the broken stretch constraints, re-parent the skirt chains, and normalize the control curve sizes so animators stop fighting the helpers. Validate every animation clip against the new rig, export fresh previews, and write the migration notes for the outsourced cinematics team.",
      priority: "medium",
      phaseId: "ph2",
      order: 1,
      startDay: 12,
      endDay: 20,
      assigneeIds: ["tu2"],
      color: "#63e6be",
    },
    {
      id: "tk6",
      title: "Shader graph refactor",
      description:
        "Split the monolith terrain shader into a library of composable nodes: triplanar base, slope-blend, detail decals and a weather pass that art direction can dial per biome. Profile the frame budget on the mid-tier reference machine after each extraction, keep parity screenshots in the review thread, and land the whole series behind a feature flag until the capture suite is green.",
      priority: "urgent",
      phaseId: "ph2",
      order: 2,
      startDay: 14,
      endDay: 24,
      assigneeIds: ["tu2", "tu6", "tu4"],
      color: "#e879f9",
    },
    {
      id: "tk7",
      title: "Localization sweep",
      description:
        "String-hunt the whole build: find hard-coded text, overflowing layouts in German, missing plural forms in Russian, and the placeholder art still lingering in the EFIGS branches. Fix the extraction script so new dialogs land in the translation queue automatically, then coordinate the courier drop with the vendors so the translated strings return before the polish phase locks.",
      priority: "low",
      phaseId: "ph2",
      order: 3,
      startDay: 16,
      endDay: 22,
      assigneeIds: ["tu5"],
      color: "#b197fc",
    },
    {
      id: "tk8",
      title: "Perf profiling",
      description:
        "Profile the full campaign on all three target tiers: GPU passes, draw-call spikes, hitches on level streaming and the audio mixer's worst-case DSP budget. Produce a ranked fix list with repro steps and video captures for the top ten offenders, pair with the responsible owners through their fixes, and re-run the suite every night until the release candidate holds the frame budget.",
      priority: "high",
      phaseId: "ph3",
      order: 0,
      startDay: 26,
      endDay: 34,
      assigneeIds: ["tu4", "tu2"],
      color: "#c3fae8",
    },
    {
      id: "tk9",
      title: "Trailer cut",
      description:
        "Cut the one-minute announce trailer from the capture playlist: cold-open environment beats, the gameplay rhythm section, then the key-art logo sting. Sync every cut to the licensed track's stems, keep two alternate endings for the platform variants, and book the sound designer for a final pass once the edit is locked — no picture changes after that session, promise.",
      priority: "medium",
      phaseId: "ph3",
      order: 1,
      startDay: 30,
      endDay: 40,
      assigneeIds: ["tu1", "tu5"],
      color: "#fcc2d7",
    },
    {
      id: "tk10",
      title: "Release checklist",
      description:
        "Walk the release checklist end to end: store metadata in twelve locales, age-rating questionnaires, the day-one patch notes draft, cloud-save migration smoke tests and the rollback plan if the certification team bounces the build. Every line needs a named owner and a green check in the tracker; anything still yellow by Thursday escalates to the production review.",
      priority: "urgent",
      phaseId: "ph3",
      order: 2,
      startDay: 38,
      endDay: 45,
      assigneeIds: ["tu5", "tu1", "tu4"],
      color: "#ffe066",
    },
  ];

  state.nextId = 10;
  return state;
}

// ─── Tables seed ─────────────────────────────────────────────────────────────

/** The TEAM MEMBERS table: one row per user (roles joined, site name). */
export function createMembersTableState(): TableState {
  const state = createTableState();
  state.columns = [
    { id: "tc1", label: "Name", width: 160 },
    { id: "tc2", label: "Roles", width: 220 },
    { id: "tc3", label: "Location", width: 140 },
  ];
  state.rows = [
    { id: "tr1", label: "Layla Hassan", cells: ["Layla Hassan", "Digital Art, Management", "Cairo HQ"] },
    { id: "tr2", label: "Omar Farouk", cells: ["Omar Farouk", "Dev", "Berlin Outpost"] },
    { id: "tr3", label: "Mariam Ali", cells: ["Mariam Ali", "Digital Art", "Alexandria Studio"] },
    { id: "tr4", label: "Yusuf Adeyemi", cells: ["Yusuf Adeyemi", "Dev, QA", "Cairo HQ"] },
    { id: "tr5", label: "Sara Kim", cells: ["Sara Kim", "Management", "Berlin Outpost"] },
    { id: "tr6", label: "Diego Torres", cells: ["Diego Torres", "Digital Art, Dev", "Alexandria Studio"] },
  ];
  state.nextId = 6;
  return state;
}

/** The GEO LOCATIONS table: one row per pinned site (country + region). */
export function createGeoTableState(): TableState {
  const state = createTableState();
  state.columns = [
    { id: "tc1", label: "Location", width: 160 },
    { id: "tc2", label: "Country", width: 140 },
    { id: "tc3", label: "Region", width: 160 },
  ];
  state.rows = [
    { id: "tr1", label: "Cairo HQ", cells: ["Cairo HQ", "Egypt", "Al Qāhirah"] },
    { id: "tr2", label: "Alexandria Studio", cells: ["Alexandria Studio", "Egypt", "Al Iskandarīyah"] },
    { id: "tr3", label: "Berlin Outpost", cells: ["Berlin Outpost", "Germany", "Berlin"] },
  ];
  state.nextId = 3;
  return state;
}

// ─── Geo seed ────────────────────────────────────────────────────────────────

/** The geo state: Africa drill (continent → Egypt) + the three studio sites.
 *  Region ids verified against WORLD_REGIONS: "c-af" (Africa), "EG"
 *  (Egypt), "EG-ALX" (Al Iskandarīyah — a real Egyptian province), "DE"
 *  (Germany). */
export function createDefaultGeoState(): GeoState {
  const state = createGeoState();
  state.selection = { continentId: "c-af", countryId: "EG", provinceId: null };
  state.locations = [
    { id: "gl1", name: "Cairo HQ", regionId: "EG" },
    { id: "gl2", name: "Alexandria Studio", regionId: "EG-ALX" },
    { id: "gl3", name: "Berlin Outpost", regionId: "DE" },
  ];
  state.nextId = 3;
  return state;
}
