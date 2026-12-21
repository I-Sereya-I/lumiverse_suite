# Lumiverse Suite

`lumiverse_suite` is Lumiverse's single installable P19 frontend extension. It
ships a nine-module feature suite as one repository and one install record. The
module identifiers below are registry IDs, not independently installable
extensions.

## Feature showcase

The suite extends Lumiverse from the homepage through the full chat workflow. Start with the redesigned character library, then explore the connection, toolbar, lorebook, portrait, and customization surfaces included in the extension.

### Homepage character library

`homepage_library`, `character_display`, and `character_library_scope` turn the homepage into a searchable visual library with filters, sorting, tags, favorites, scope controls, theme support, and infinite scrolling.

[![Lumiverse homepage character library with infinite scrolling](docs/showcase/homepage-character-library.jpg)](docs/showcase/homepage-character-library.jpg)

Open a character profile directly from the library to review its portrait, metadata, tags, attached lorebooks, and latest chat.

<p align="center">
  <a href="docs/showcase/homepage-character-profile.png">
    <img src="docs/showcase/homepage-character-profile.png" alt="Character profile panel opened from the Lumiverse homepage" width="360">
  </a>
</p>

The library inherits the active Lumiverse theme.

[![Lumiverse homepage character library using an alternate theme](docs/showcase/homepage-alternate-theme.jpg)](docs/showcase/homepage-alternate-theme.jpg)

### Connections picker

`connections_picker` provides one searchable surface for providers, models, saved connections, profiles, and tags.

https://github.com/user-attachments/assets/88ede26c-b8af-4115-b45f-25cf3798ad87

### Quick toolbar

`quick_toolbar` keeps frequent actions close to the conversation and supports both compact and expanded layouts.

#### Compact toolbar

https://github.com/user-attachments/assets/a99bfb98-0a02-4e38-9b89-66ae886cbfcb

#### Expanded toolbar

https://github.com/user-attachments/assets/d3b15b7e-4433-43d0-a673-84fe1861551f

### Lorebook workflow

`lore_indicator`, `lorebook_token_counts`, and `lorebook_workspace` surface active entries and token impact while offering floating, split, and full-workspace editing modes.

#### Lore panel

https://github.com/user-attachments/assets/ae205559-25c2-459a-80ab-05507d36cd3d

#### Docked indicators

https://github.com/user-attachments/assets/05afb85d-c5d0-49c2-8ff2-5b3daf6a6ea4

#### Floating editor

https://github.com/user-attachments/assets/3e827a3e-ec43-4e07-a791-8358a8478e02

#### Split editor

https://github.com/user-attachments/assets/084a1927-35b2-4419-9c25-8d0fcae9f318

#### Full workspace

https://github.com/user-attachments/assets/c4ee4eb4-dccf-4ae2-9731-cb8276d12c46

### Character portrait dock

`portrait_dock` can pin, resize, reposition, dock, or float the active character portrait without covering the conversation.

https://github.com/user-attachments/assets/ebb40af0-09e5-4712-a6af-300c41d52320

### Portrait Studio

`portrait_studio` gives portraits some variety without touching Lumiverse itself. Open it from **Settings → Portrait Studio** or the **Portrait Studio** composer action.

- **Pinned or rotating portraits:** Pin one image instead of the default avatar, or rotate through images picked from the character's native gallery on a timer. You can set the interval, the order (in order or shuffle), and the crossfade. Rotation can also advance on every message, and pauses while you hover.
- **Sprite reactions:** Give an image trigger words, or reuse its gallery caption. When the latest message mentions one, that image is shown. The word mentioned last wins, and `/regex/` triggers work. Lumiverse expression-detection labels also count as triggers.
- **Persona portrait dock:** Click a character's avatar in chat to open the character portrait dock. Click your own avatar to open a separate persona dock, and keep both open at once. The persona dock has the same controls as the native dock: pin, aspect lock, dock left/right or float, fit smaller, original size, fit available, and close. It also has eight resize handles and a right-click menu. Like the native dock, a docked persona or group dock sits in the chat layout flush against its edge, and the chat column makes room for it. A floating one hovers over the chat.
- **Group chat dock:** Uses the same dock as the persona dock. It shows the current speaker, or every member with the speaker highlighted. Group members use their own images, rotation, and sprites.
- **Dock customizers:** The persona and group docks each have a settings card like the native Portrait Dock settings. Each card covers enable/show, open at original size, remember size and position, default and current side, what dragging a docked portrait does (switch sides like the native dock, or stay on its side), snap to edge, hover controls and their size, portrait opacity and frame opacity (0% removes the border and shadow, for transparent PNGs), pin, aspect lock (current and default), min/max width and height, remembered size and position, and reset buttons.

The character dock override needs the suite `portrait_dock` module enabled with the dock open.

### Composer customization & quick actions

`composer_actions` and `customize_composer` introduce a brand-new customization button and configuration modal built from scratch for the chat input bar—features that did not exist previously in Lumiverse.

- **106+ Action Catalog:** Attach, hide, and manage modular actions directly from the composer.
- **Live Drag-and-Drop:** Dedicated reorder handles let you structure buttons to match your typing workflow.
- **Inline Author's Note Drawer:** Trigger an inline parameter drawer to modify instructions, injection depth, and role directly above the input box without navigating away from the conversation.

https://github.com/user-attachments/assets/2e98bb8d-8cc7-4e0a-b9ea-72833ac62ad8

*([Public mirror](https://raw.githubusercontent.com/I-Sereya-I/lumiverse_suite/main/docs/showcase/composer-customization.mp4))*

### Quick toolbar in-situ configurator & top dock placements

`quick_toolbar` now includes an in-situ `TOOLBAR` drawer with live geometry sliders and brand-new top dock placement modes for both toolbar variants:

- **Top Dock for V1 and V2:** Added a dedicated **Chat top dock** option for both the standard **V1 Free** and **V2 Adjacent** variants, with native action retention and width-stretch support.
- **Full-Width Extended Top Bar:** Option to extend and stretch the top bar fully across the chat width.
- **In-Situ Sliders & Live Drag-and-Drop:** Adjust icon size (20px–33px), label typography, opacity, scale, and rotation, plus reorder icons on the live surface.

#### Full-width extended top dock layout

https://github.com/user-attachments/assets/611de0e2-8d97-4941-8512-61172d45366c

*([Public mirror](https://raw.githubusercontent.com/I-Sereya-I/lumiverse_suite/main/docs/showcase/quick-toolbar-top-dock-extended.mp4))*

#### In-situ slider controls

https://github.com/user-attachments/assets/f9d7ac50-e397-4f4a-a2c9-c175002342dd

*([Public mirror](https://raw.githubusercontent.com/I-Sereya-I/lumiverse_suite/main/docs/showcase/quick-toolbar-insitu-controls.mp4))*

### Message editor "Edit and Send" ergonomics

Introduces a brand-new **Edit and Send** button to the message editor that did not exist previously:

- **Left/Right Ergonomic Positioning:** Toggle the Edit and Send button position between `Left` and `Right` to suit one-handed, desktop, or tablet workflows.
- **Instant Swipes & Branching:** Edit previous messages and instantly trigger a generation swipe, with controls to branch or continue linearly.

https://github.com/user-attachments/assets/7e0c48fd-f8c2-440f-9036-ad5027ae0c56

*([Public mirror](https://raw.githubusercontent.com/I-Sereya-I/lumiverse_suite/main/docs/showcase/edit-and-send-positioning.mp4))*

### Embeddings readiness & Memory Cortex fallback chains

Adds brand-new fallback pipelines for both **Vector Embeddings** and **Memory Cortex**—neither feature had fallback options in Lumiverse prior to this update:

- **Embeddings Diagnostics & Fallback Profiles:** 4-step readiness status check (status, API key, dimensions, vectorization) and fallback connection profiles.
- **Multi-Tier Secondary LLM Sidecars:** Configure failover model tiers for Cortex extraction (e.g. Gemini tiers cascading down to offline heuristic parsing).

#### Embeddings & Cortex model selection

https://github.com/user-attachments/assets/c5d1fcf3-fd3f-4d4c-b8d1-01476d85ee73

*([Public mirror](https://raw.githubusercontent.com/I-Sereya-I/lumiverse_suite/main/docs/showcase/cortex-embeddings-model-selector.mp4))*

#### Multi-tier LLM sidecar fallback pipeline

https://github.com/user-attachments/assets/da3b8bd6-74ef-4080-869d-f22a7ba96ce0

*([Public mirror](https://raw.githubusercontent.com/I-Sereya-I/lumiverse_suite/main/docs/showcase/cortex-sidecar-fallbacks.mp4))*

### Suite settings

Configure toolbar actions and order, picker variants and dimensions, library density and metadata, lorebook presentation, and portrait behavior from the suite's settings surfaces.

https://github.com/user-attachments/assets/f7d688af-d1b7-4dca-bd96-8cf4d895c9f9

## Identity and layout

- Source: `spindle-extensions/lumiverse_suite/`
- Installed identity: `lumiverse_suite`
- Frontend entry: `src/index.ts` exports `setup`; the browser ESM build writes
  `dist/frontend.js`.
- Backend entry: none. `spindle.json` declares `entry_frontend` only.
- Manifest: `spindle.json`, including the literal JSON field `"dev_mode": true`
  and the suite's declared permission union.
- Type dependency: this package pins `lumiverse-spindle-types` to `0.6.12` in
  `package.json`.

The current P19 registry contains:

- `quick_toolbar` — host action and command toolbar.
- `lore_indicator` — activated-lore indicators and their display variants.
- `connections_picker` — connection, profile, model, and tag picker.
- `portrait_dock` — portrait dock and image-preview surface.
- `character_display` — character display/grid and its settings surfaces.
- `character_library_scope` — mine/shared character-library scope controls.
- `lorebook_token_counts` — token-count badges for world-book entries.
- `lorebook_workspace` — world-book entry table and editor workspace.
- `homepage_library` — homepage character library and preview.

All nine modules are registered by `src/frontend.ts` and share the suite
lifecycle. They are not separate manifests, packages, deployment targets, or
database identities.

## Runtime behavior

- `setup(ctx)` installs the lifecycle-owned theme bridge, starts the registered
  modules, and returns an asynchronous teardown function. Teardown stops modules
  in reverse order, disposes module styles and the suite bus, and removes
  suite-owned module nodes; repeated teardown is safe.
- Module enable settings control whether a module mounts its resources. When
  disabled, a module removes all suite-owned presentation resources, styles,
  listeners, watches, and settings registrations. Host-owned/native content is
  preserved; disabling a module removes its handlers and injections so native
  behavior resumes. Host adapters prefer native surfaces and only create
  clearly suite-owned fallback roots when a host surface is unavailable.
- Suite settings are namespaced as
  `spindle:lumiverse_suite:<module>:<key>`.
- Manifest permissions are declarations, not startup prompts. Starting the
  suite, enabling a module, and inspecting read-only host surfaces do not request
  permission. A protected action requests exactly the one capability it needs,
  immediately before the action, through
  `ctx.permissions.request([permission], { reason })`. If the request is denied
  or fails, the action is not performed and no partial feature state is left
  behind.

## Build and test entrypoints

From this directory, use Bun:

```sh
bun install
bun run build
bun run test
```

`bun run build` bundles `src/index.ts` for the browser as ESM at
`dist/frontend.js`. `bun run test` invokes the package's `bun test` suite.
`bun run typecheck` and `bun run lint` are also available package scripts. Keep
`dist/` untracked so the host can perform its own frontend build.

## Local deployment

Deploy the entire suite as one transactional copy unit:

```text
spindle-extensions/lumiverse_suite/
  -> data/extensions/lumiverse_suite/repo/
```

`scripts/deploy-local-extensions.ts` stages a fresh sibling directory, validates
the suite, then replaces `repo/` with same-volume renames and rollback. It does
not overlay the live destination recursively or deploy module-specific targets.
After copying an update, rebuild, restart the host to resync the manifest and
permissions, then hard refresh.

## License

Lumiverse Suite is source-available under the [Lumiverse Suite Community License](LICENSE.md), which is adapted from the Lumiverse Community License v2.1. You may use and modify it for personal, academic, and non-profit purposes. Redistribution, public hosting, commercial use, government use, and AI/ML training are not allowed without written permission, and improvements must be contributed back. Lumiverse Suite is an unofficial community extension and is not affiliated with or endorsed by the Lumiverse project.
