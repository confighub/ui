# The row panel of a Unit (View explorer)

> Read this before you change the panel that opens beside the table when a Unit row is clicked.
> The code is in `src/pages/x/view-explorer/`. Paths below are relative to that folder, unless
> they start with `src/`. Row selection, compare mode and the hold are in
> [`view-explorer-compare.md`](view-explorer-compare.md).

## What it shows

A Unit row opens on **Summary** (default) and **Resources (N)**. Space and Resource rows keep
their own tabs. Summary has three parts:

- **The verdict.** One headline in a status colour, a detail sentence, the causes and the facts,
  each on its own line with a fix link, and one primary button.
- **Other actions.** A list; each item says what it does and its key. A disabled item stays
  focusable and says why.
- **The group.** The counts of the Unit's group, in the words of the table's Status column, and
  the next Unit that needs attention.
- **Details.** The view's columns for this Unit, each with a quiet column mark, then its display
  name, labels, Created and Updated where the view has no column for them
  (`components/DetailsList.tsx`; the lines are built in `ResultsPane`'s `details`). The Details tab
  of a Space with no Component lists only the column lines.

In the Board and Matrix layouts the panel is 480px wide (`ROW_PANEL_WIDTH`,
`results/ResultsPane.tsx`). In the Table layout it takes the width the rail leaves (below).

## The rail (Table layout)

A row opened in the Table layout folds the table into a **rail** at the left, 300px wide
(`RAIL_WIDTH`), and the panel takes the rest of the width. It is the same `ExplorerTable`
(`rail` prop), so its folds, its selection and its place in the list stay.

- **Rows.** One line each (`RAIL_ROW_HEIGHT`): the status mark and the name (`table/RailMark.tsx`,
  the Board's and the Matrix's status colours). For Units and Spaces the mark is in the checkbox
  track and gives way to the checkbox when the row is pointed at, focused or picked; a Resource row
  (no checkbox) has it last. A Unit is named `space/unit`: the Space is a muted cell of its own, so
  the name cell holds the slug alone. A Resource row also shows its type. Group headers take their
  short form (`GroupHeaderRow compact`): no field name, counts as numbers.
- **Checkboxes.** In the whole table every Unit row shows its checkbox, an unticked box in the
  theme's `grey.400` (the theme's own checkbox grey is too light for a table). A Spaces table shows a
  row's checkbox, a group header's and the select-all box on hover and focus, and all of them once
  one is ticked (`quietPicks` in `table/ExplorerTable.tsx`; they are hidden from sight only, so they
  keep their names). A group header's picks the group's rows, or takes them all out
  (`pickMany` / `unpickMany`).
- **Head.** **Table** (`t`) and where the open row is ("12 of 265"). No column header.
- **Move.** A click on a row, or ↑/↓ and j/k with focus on a rail row, opens the row above or below
  and keeps the focus in the rail; in the panel they work as before.
- **The whole table.** `t`, **Table**, a double-click on the rail's edge or a drag of it past 560px
  shows the whole table and folds the panel to a 44px strip at the right (its name and `t`). The
  panel stays mounted, hidden like the layout behind compare mode, so its tab and scroll are kept.
  `t`, the strip, or opening a row brings the rail back. `t` is the page's Table-layout key: with a
  row open in the Table layout it calls the slot `toggleRailTable` instead.
- **Width.** The rail's edge drags between 240 and 640px; past 560px it lets go into the whole table.
- **The lens column** folds to its 36px rail while the rail is shown, as below 1360px of window:
  opened, it floats over the rail and folds again when the rail closes (`railOpen` in
  `ResultsProvider`; not kept as a preference). Compare mode leaves it as it was: folded when
  compare began beside the rail, open when it began from the whole table.

## A Space row that is a Variant

A Space with a Component opens the Components view's pane for it (`variant-panel/VariantPanel.tsx`):
`AppComponentView` in `displayMode='pane'`, which draws the pane alone, filling the panel
(`ComponentSidePane fill`), with the open row as its selection. It reads the Component's Spaces
(`listComponentSpaces`, polled as on the Components page) and the Targets. A link in the pane to
another Variant (Fix in origin, the pane's own selection) opens that Space's row. A Space with no
Component keeps the Details tab. Picked Spaces compare as Units do, and compare mode covers an open
Variant the same way ([`view-explorer-compare.md`](view-explorer-compare.md#comparing-spaces)). That
is the one way to compare here: the pane's own Compare button and bar are left out (the pane shows
them only when its host passes `onCompareSelectionChange`, as the Components page does).

- **The title row** names the Component before the Variant (`alwaysNameComponent`) and has ↑ and ↓,
  which open the row above or below, as the keys do (`titleActions`).
- **Summary**, the first tab, which each Variant opens on (`ComponentSidePane summary`, drawn by
  `variant-panel/VariantSummary.tsx`; the Components page has no Summary). The status from the
  Component's `summary=true` counts (Gated, then Unreleased changes, then Stale; a Base is never
  released), its causes and one primary action; the other actions; then **Details**: the view's
  pinned fields of this Component first (the value here, set here against its upstream), the view's
  columns, the other facts. Each action goes to the pane's tab that does it (`PaneSummaryApi.go`):
  Gates, Releases, Configuration's Incoming scope (the upgrade) or Settings; an action the Variant
  cannot take says why. **Create a Variant from this one** is the pane's own Create variant
  (`PaneSummaryApi.createVariant`). A panel 760px wide or more puts the actions in a column beside
  the status and the details (a container query on the Summary).
- **The same place on the next Variant.** `ComponentSidePane keepPlaceOnSwitch` keeps the tab, the
  scope and the open Units (matched by slug) on a move, and the pane's title rows stay in place (they
  do not fold away on scroll), so a line's place in the list is its place on screen.
  `variant-panel/place.ts` reads the top line as the list rests (Unit slug, resource section, field
  path, offset) and finds it again on the next Variant, by those, never by position: the field,
  else its resource, else the Unit. It waits for the new Variant's list (`data-space-id` on the
  pane) and stops as soon as the reader scrolls.
- **The lineage map** (`variant-panel/LineageMap.tsx`, model `lineage.ts`) sits under the pane's
  title: the root, a row per Variant others take from (in promotion order: dev, test, uat, prod,
  then by name), and under each its Variants as marks, worst first, in the Components view's mark
  styles. It is drawn from each Space's `UpstreamSpaceID`, with the counts of a `summary=true`
  read of the Component's Spaces. A click on a mark, a row's head or the root opens that Variant;
  ← and → step in map order, from the panel and the rail. It starts folded to one line: the chain
  down to this Variant, "k of N under <Base>", the steps. **Show map** (`m`) shows it whole, and
  **Hide map** folds it again. The choice is kept in this browser. `m` is the page's Matrix key: with a Variant open it calls the slot `toggleLineageMap`.
- **The rail's marks** for Spaces are the map's: Gated (a ring), Unreleased changes, Stale, quiet; a
  Space read without its counts has no mark.
- **The Status column** of a Spaces view (`Status`, `spaceStatusLabel` in `model/fields.ts`) words
  the same counts: Gated, Unreleased changes, Stale or Up to date, and nothing when the counts were
  not read. Its `order` sorts and groups worst first ("Status worst first"). A view that shows it
  asks the Space list for the counts (`summary`), as a count column does. The cell is one chip for
  the worst condition, in the mark's hue, with "+N" for the others and the Unit counts on hover.
  Up to date shows nothing (status by exception); the word is there for assistive technology only.
  It is the second default column of a Spaces view, after the name and before Component; the
  count columns, Units and Updated stay in Add a column.
- **One Component.** When every row of a Spaces table is a Variant of one Component, the table says
  the Component nowhere: no Component column (unless the viewer sized it; Add a column › This view's
  columns brings it back), no Component group row (the rail keeps its header), and each Variant goes
  by its Variant name, its slug on hover, under a "Variant" head. A pinned field's column shows only
  while a Variant of its Component does; the filter column still lists the pin.
- **One palette in a Spaces table.** The Status chips, the group headers' counts ("3 unreleased
  units", in the rail as the rows' square marks) and the count columns use the Components view's
  colours (`componentTheme.variation` for unreleased, `upgrade` for upgradable), as the rail's marks
  and the lineage map do. As text (a Status word, a count), upgradable takes the darker
  `upgradeInk`, because `upgrade` is under 4.5:1 on white (`SPACE_STATUS_INK` in `table/format.ts`).
  Unit and Resource tables keep the explorer's status colours.
- **Fold up to date** (on by default in a Spaces view in the Table layout; a check item in the toolbar's View menu turns it off) folds each group's
  up-to-date Variants into one line after its other rows: "34 up to date" with the quiet mark
  (`table/QuietRow.tsx`); a click opens it, and they follow it. It is part of the view
  (`ViewDef.foldQuiet: false` when off, the annotation `ui.confighub.io/fold-quiet: 'false'`, a
  link's draft, the change list; `foldsQuiet` in `model/view-codec.ts`), and it makes the Space list
  ask for the counts, Status column or not. `foldQuiet` in
  `model/grouping.ts` works on the flattened list, so only the table has folds; a group with fewer
  than two quiet rows keeps them as rows. Open folds are kept per tab for the visit, as folded
  groups are, and a move onto a folded Variant (↑ ↓, a reveal) opens its fold. Folding hides no
  row from the filters: the count, the selection and ↑ ↓ still go over every row.

## Pinned fields (a Spaces view)

A field's hover card in a Variant's Configuration has **Pin as a column** (`FieldActions`, through
`SpecSheet onTogglePin`, `ComponentSidePane onTogglePinField` and `AppComponentView`). A pin names
the field by the Component, the Unit's slug, the resource's kind and name, and the path
(`model/pins.ts`); the same field again is the same pin.

- **Part of the view.** `ViewDef.fieldPins`, changed by the reducer's `addFieldPin` and
  `removeFieldPin` (each a draft and an undo step), saved as one annotation each
  (`ui.confighub.io/field-pin-N`, at most 8), and carried in a link's draft. Switching the entity
  drops them. They are not `View.Columns`: the server does not compute them.
- **Values.** `queries/usePinValues.ts`, read in `ResultsProvider`: the Units with the pinned slug in
  the Spaces of the pin's Component (one chunked list), their configuration (one bulk read), and the
  field found in each by resource and path (`variantValues.ts`'s `fieldValueInSheet`, as Inspect
  does). Each value is compared with the same field in the Space's upstream (`UpstreamSpaceID`, now
  read for every Space row): **set here** (ink, 600) or the same (grey). A Variant without the field
  says "none"; a Space of another Component shows nothing. Until the reads have answered, cells show
  a placeholder, never "none".
- **In the Variant's pane.** The pinned fields of the open Variant are at the top of Configuration
  (`variant-panel/PinnedFields.tsx`, through `ComponentSidePane configTop`) and first in the
  Summary's Details; in the list each pinned field carries a rust pin (`PinnedMark`, from the sheet
  overlay's `pinned` keys, which `SpecSheet` finds with `isPinned`).
- **Columns.** In the whole table, after the name (`table/PinColumn.tsx`). The head names the field
  and, in the whole table, its resource; a click opens its menu: how its values spread
  over the shown Variants of the Component (each value and its count, how many set it here), **Show
  in the config** and **Unpin**. In the rail, the pins that fit beside the name: the rail widens by
  each pin's column while it takes at most half of the results (`pinsThatFit`); a header row names
  them. The lens column lists the pins under Sort (`lenses/PinnedSection.tsx`), each with × to unpin.
- **Filter by a pinned value.** In the pin's menu a value filters the rows to the Variants with
  that value (a second click clears it), and **Only where it differs from upstream** to those that
  set the field themselves; both can be on. The filter is the pin's (`Pin.filter`), saved in its
  annotation and carried in a link. It is not a lens: the values are read in the browser, so it has
  no WHERE and text mode does not show it. `ResultsProvider` adds each pin filter as one more match
  set (`pinFilterKey`), beside the server's, so the rows and every count follow it; until the values
  are read the set is unknown and filters nothing. The Filters list shows it with its count and ×
  (`PinFilterRow`), the Pinned list says it, the column head has a filter mark, and the change list
  names it. The menu counts its values over the rows the other filters let through.
- **Group by a pinned value.** **Group by <field>** in the pin's menu adds the pin as a group level
  (its key is the pin's column, `vx:pin:<id>`), after any others; the menu then offers to stop. The
  level's values are the pin's values, so `ResultsProvider` builds one level per pin (`pinLevels`)
  and every place that builds the groups takes it (`groupLevelsFor`'s `extra`): the table, its
  order for ↑ ↓ and the slot letters, and the compare rail. Spaces of other Components, and every
  row until the values are read, go to the empty group. The group header and the Group list name
  the field; a group's value filters by it, as the menu's values do. A saved View writes the key by
  the pin's place (`positionalPinKey`, the id a saved View gives the pin), and the comparison that
  marks a view changed sees pins by place too. Unpinning drops the pin's group level.
- **To the field.** A click on a pinned value opens that Variant on Configuration at the field; Show
  in the config does it on the open Variant, or the first of the Component. `ResultsPane`'s
  `showPin` opens the row and sends a `PinReveal`, which it clears once the panel has handled it
  (`onPinRevealDone`), so a panel mounted later never acts on it again; the Variant's panel asks the pane for
  Configuration (`paneTabFocus`, the pane's `tabFocus`) and `place.ts`'s `revealField` opens the
  Unit, scrolls to the field by its resource and path, and marks it for a moment. A pinned field's
  name in the Summary or at the top of Configuration does the same in the open Variant.


## Layers

| Layer | Files | Rule |
|---|---|---|
| Pure model | `unit-panel/attention.ts`, `conflicts.ts`, `verdict.ts`, `group-context.ts`, `keys.ts`, `gate-check.ts`, `links.ts`, `upgrade-preview.ts` | No React, no MUI. Tested without a browser. |
| Text and colour | `unit-panel/copy.ts`, `tones.ts` | Every string and every tone. |
| Hooks | `unit-panel/useUnitPanel.ts`, `useUnitPanelData.ts`, `useGateChecks.ts`, `useSettledId.ts` | Build the model (`view/types.ts`, `UnitPanelModel`). |
| Views | `unit-panel/view/*` | Draw the model only. |

A new look changes `view/*`, `copy.ts` and `tones.ts`, and nothing else.

## State

- **The open row** is kept by id in `ResultsPane` (`OpenedRow`). Each render reads the row from
  `universe.rows` by that id, so the panel follows a refetch after an upgrade or a restore. The
  row as it was opened stands in only when the id has left the rows; the panel then says the Unit
  no longer exists and offers nothing to run.
- **The tab** is kept while the panel moves from row to row, and goes back to Summary on close.
- **Settling.** `useSettledId` gives the open id once the panel has stayed on it for 150 ms. Until
  then the panel reads nothing new, so holding `j` reads nothing for the rows it passes. A Unit
  read before shows its verdict at once from the cache, and so does the Release its Space runs.
- **The dialog** (`PanelDialog`, `view/types.ts`) belongs to the Unit it was opened on. A move to
  another row closes it.
- **The live region** says "`<slug>`, k of N. `<headline>`" once per row the panel settles on. It
  waits for the read, and for a new answer when the cache holds an error from an earlier visit.

## Data and cache keys

The panel reads for the open Unit only, never for other rows.

| Read | Arguments (the cache key) | When | Tag |
|---|---|---|---|
| The rows (`useUniverseRows`) | `listAllUnits`, with `ValidationErrors` in the select | Always | `Unit` |
| The Unit | `getUnit {spaceId, unitId, include: 'TargetID,SpaceID,UpstreamUnitID,UpstreamSpaceID'}` | Settled | `Unit` |
| Author of the head revision | `listExtendedRevisions {spaceId, unitId, where: 'RevisionNum = <head>', include: 'UserID'}` | Settled, with revisions to release | `Revision` |
| The Space's Component | `getSpace {spaceId, select: 'ComponentID', include: 'ComponentID'}` | Settled, the Space has a Component, revisions to release | `Space` |
| The Release's live status | `useRunningReleases([{spaceId, releaseTargetId}])` (`src/pages/x/apps/`) | Settled, the Space has a release Target | `Release` |
| The unreleased diff | `getUnitDiff {spaceId, unitId, from: <released>, to: <head>}` | The diff dialog is open | `Unit` |
| The upgrade preview | `getUnitUpgradePreview {spaceIds: [spaceId], upstreamUnitIds: [upstreamUnitId], include: 'Diff', basis: '<unitId>:<upstreamRev>:<upstreamHead>'}` (`src/pages/x/apps/upgradePreviewApi.ts`) | The preview dialog is open | none |
| A gate check | `checkUnitGate` mutation (`queries/gateCheckApi.ts`) | On click | invalidates none |

- The preview is a dry run (`PATCH /unit?upgrade=true&dry_run=true`) and writes nothing. It covers
  every Unit of the Space with the same upstream; `previewEntry` picks this Unit's entry. `basis`
  is not sent: it keys the cache on the revisions, so a new upstream revision or an upgrade asks
  again.
- The gate check runs the gate's Trigger with `StopOnError: false` and no
  `UpdateValidationResults`. It stores nothing, so it must not refetch the rows.
- The Release reach ("Release `<Space>` (N Units)") is counted from the rows already loaded: the
  Units of the Space on its release Target with revisions to release. The rows refetch after a
  write, so the count follows.
- A `getSpace` that answers without a Component (the row's id is out of date) counts as "not a
  Component", so the verdict does not wait for it.

## The verdict

`buildVerdict` (`unit-panel/verdict.ts`) is a pure function of the row (`RowFacts`), the read
(`FetchedDetails`), the gate checks and the place in the view. Causes come in this order: withheld
conflicts, failing gates, gates being checked, unmet needs, unreleased revisions, an upstream
that is ahead. Kept conflicts (`ProtectedPath`, `Subtracted`), gate warnings and the Release's
live status are facts, never causes. `awaiting/triggers`
means "being checked", never "fails".

**Headline, first match:**

| Condition | Headline | Tone |
|---|---|---|
| The read is loading and the row shows no cause | Checking… | muted |
| Withheld conflicts | Needs a decision: N changes were not applied | blocked (red) |
| A gate fails | Blocked: rev H cannot release (with revisions to release), else A gate fails on rev H (N gates fail on rev H) | gated (amber) |
| Gates are being checked | Checking gates on rev H | info |
| Needs are not met | Needs from upstream are not met | attention (amber) |
| Revisions to release | Ready to release: rev H is not released | attention (amber) |
| Upstream is ahead | Upgrade available: upstream is at rev U | upgrade (purple) |
| No Target | Not targeted: no Release includes this Unit | muted |
| The read failed | Could not confirm: details did not load | muted |
| Otherwise | Nothing to do: rev H is released | ok (green) |

**Primary.** Until the read is ready it is a disabled "Checking…"; after a read that failed, a
disabled "Unavailable"; a gone Unit has none. Then the primary is the action of the first cause,
so it always answers the headline; the other causes' actions stay among the other actions:

| First cause | Primary |
|---|---|
| Withheld conflicts | Review conflicts |
| A failing gate | Check again (a gate with a known Trigger), else Edit at `<path>` |
| Gates being checked | none |
| Unmet needs | Open Links |
| Revisions to release | Release `<Space>` (N Units), when the Space can release from here; else none |
| Upstream ahead | Preview upgrade |
| No cause | Go to `<next Unit>`, when one needs attention |

Status never uses the brand colour; orange marks only the primary, the fix links, the active tab
and the section markers.

## Actions and their confirm steps

No action writes without a confirm. Links open the Unit page in a new browser tab, with the way
back to this view (`explorer=`).

| Action | What it does | Writes |
|---|---|---|
| Review conflicts, Edit config (`e`), Open Links, Restore a revision… | Link to the Unit page (`tab=2`, `tab=1`, Links, `tab=2`) | No |
| Release `<Space>` | Link to the Components view (`/components?app=&space=`), which releases | No |
| Check again | The gate check above, result inline on the gate's line | No |
| See diff | `DiffDialog`, read only | No |
| Preview upgrade, Upgrade (`u`) | `UpgradePreviewDialog`: this Unit's diff and the dry run's conflicts. Footer: **Close**, **Upgrade…**. **Upgrade…** is on only once the dry run answered for this Unit without an error; else it is off, with the reason beside it (waiting, could not be read, did not cover this Unit, would fail). If the row's upstream moves while it is open, it is off with "The upstream changed; preview again" and **Preview again** (`upgradeBlock`, `isStalePreview`) | No |
| Upgrade… (in the preview) | Closes the preview and opens `BulkUpgradeModal` (`src/pages/unit-list/components/modals/bulk-upgrade-modal/`) with `unitsToEdit=[row.Unit]` | Only on its **Upgrade**: `PATCH /unit?upgrade=true&where=UnitID IN (…)` |
| Restore rev N (`r`), when head > released > 0 | `BulkRestoreModal` (`…/bulk-restore-modal/`), Last Released by default | Only on its **Restore**: `PATCH /unit?restore=…` |
| Run a Function (`f`) | Picks the open Unit, then opens the Functions panel (never closes it) | No |

After a confirmed write, `bulkPatchUnits` invalidates `Unit` (`src/state/liveness/invalidationMap.ts`),
so the rows and the Unit's read refetch, and the verdict follows. The panel then takes focus,
since the link or button that opened the confirm may be gone. It takes it in an effect, which runs
after MUI's effect cleanup gives focus back to the opener; a frame can run before that cleanup.

## Keys

The panel's keys act only while focus is in the panel (`unit-panel/keys.ts`, handled in
`ResultsPane`'s `onKeyDown`). They do nothing in text entry, with ⌘, Ctrl or Alt, or while a
dialog or menu is open.

| Key | Action |
|---|---|
| `j` `k`, `↓` `↑` | Next and previous row in table order. The table shows and unfolds the row. |
| `⇧J` `⇧K` | Next and previous Unit that needs attention, across groups, wrapping. `n` is "New temporary view", so it is not used. |
| `↵` | Runs the primary, only when the panel itself has focus and Summary is shown. |
| `u` | Opens the upgrade preview. |
| `e` | Edit config. The panel takes `e` while it has focus, so a picked cell's Exclude does not run. |
| `r` | Restore rev N, or Restore a revision…. |
| `f` | Run a Function: picks the open Unit and opens the Functions panel, never closes it. The panel stops the key, so the page's own `f` (a toggle) does not also run. Where Run a Function is off, `f` does nothing. |
| `Esc` | Closes the panel; focus goes to the row the panel shows now. |

The `?` map lists them, each labelled "while the row panel has focus" (`shortcuts/ShortcutMap.tsx`).

**Dialogs.** The panel's dialogs (`view/UnitPanelDialogs.tsx`) are portalled out of the panel, but
React still sends their keys to the panel's `onKeyDown`. The panel ignores any key whose target is
not in its own DOM, so `j` in a dialog does not move the row. Esc closes the dialog first (MUI),
and MUI gives focus back to what opened it. The page's `f` listens on the document, so the dialogs
stop `f` from reaching it. The dialogs are mounted on every tab, so a key from Resources shows its
dialog too.

## The hold

In compare mode the panel is inside `HoldWhileHidden` and gets no Unit (`useUnitPanel` is given
`row: null`). Nothing in the panel registers a shortcut, a slot or an Esc layer: its keys are in
`ResultsPane`'s `onKeyDown`, and its dialogs are plain MUI dialogs. The hold keeps that handler as
it was when compare mode began, so it reads compare mode from a ref and ignores every key then. Showing the open row in the table
is the table's own prop (`reveal`, `table/ExplorerTable.tsx`), set only by keys and the panel's
buttons.

## File map

| File | Purpose |
|---|---|
| `results/ResultsPane.tsx` | The open row by id, the table order, the panel's keys, focus on close. |
| `components/EntityDetailDrawer/EntityDetailDrawer.tsx` | The tabs; mounts `UnitSummary`, `KeysFooter` and `UnitPanelDialogs` for a Unit. |
| `unit-panel/attention.ts` | `RowFacts`, the class of a row, failing gates. |
| `unit-panel/verdict.ts` | `buildVerdict`: causes, facts, headline, primary, other actions. |
| `unit-panel/group-context.ts` | Group counts and `nextProblemIndex`. |
| `unit-panel/useUnitPanelData.ts` | The reads of the open Unit. |
| `unit-panel/useUnitPanel.ts` | The model, the actions and the dialog state. |
| `unit-panel/upgrade-preview.ts` | The preview's request, its cache key and this Unit's entry. |
| `unit-panel/view/UnitPanelDialogs.tsx` | The diff, the preview, and the upgrade and restore confirms. |
| `unit-panel/view/diff-layout.ts` | The dialogs' diff columns (path, before, after) and resource names. |
| `queries/gateCheckApi.ts` | The gate check, with no invalidation. |

## Tests

- `tests/view-explorer-unit-panel.pure.spec.ts`: every headline and primary rule, causes, facts,
  the other actions, copy, group counts, keys, the upgrade preview's request and entry.
- `tests/view-explorer-gate-check.pure.spec.ts`: the gate check's body and result.
- `tests/view-explorer-unit-panel.spec.ts`: against a seeded server
  (`tests/fixtures/view-explorer-panel-seed.ts`, Units in each state, an upstream clone, a gate).
  The tests that write (upgrade, restore) come last in the file, because they change the seed.
  It also holds `j` through 5,000 served rows within `LONG_TASK_BUDGET_MS`.
