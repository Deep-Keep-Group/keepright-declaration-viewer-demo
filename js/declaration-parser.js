/**
 * Parsing helpers for the viewer.
 *
 * A declaration is already machine-readable JSON. The work here is mostly about
 * deciding what is worth showing, grouping answers into sections, and folding
 * follow-up answers into the answer they belong to.
 */
const emptyAnswerValues = new Set(["", "undefined"]);

/** Normalise a value for display. */
function normalizeRenderableValue(value) {
	return String(value ?? "").trim();
}

/** Empty strings and the string `"undefined"` should not become fancy cards. */
function valueIsMeaningful(value) {
	return !emptyAnswerValues.has(normalizeRenderableValue(value));
}

/**
 * Treat every answer as a list while rendering.
 *
 * Text answers become a one-item array, checkbox answers are already arrays,
 * and empty answers become an empty array.
 */
function rawValues(answer) {
	if (Array.isArray(answer.value)) return answer.value;
	if (answer.value === undefined || answer.value === null) return [];
	return [answer.value];
}

/**
 * Pair raw values with human labels.
 *
 * Declarations save both because raw values are good for computers and labels
 * are good for people. If a label is missing, we fall back to the raw value so
 * the viewer still has something useful to say.
 */
export function answerLabelPairs(answer) {
	const values = rawValues(answer).map(normalizeRenderableValue);
	const labels = Array.isArray(answer.answerLabels)
		? answer.answerLabels.map(normalizeRenderableValue)
		: [];
	const length = Math.max(values.length, labels.length);
	const pairs = [];

	for (let index = 0; index < length; index += 1) {
		const raw = values[index] || "";
		const label = labels[index] || raw;
		if (index < values.length && !valueIsMeaningful(raw)) continue;
		if (!valueIsMeaningful(label)) continue;
		pairs.push({ raw, label });
	}

	return pairs;
}

/** Join answer labels into a plain bit of text. */
export function answerText(answer) {
	return answerLabelPairs(answer)
		.map((pair) => pair.label)
		.join(", ");
}

/** Best available label for the question itself. */
export function answerLabel(answer) {
	return answer.label || answer.question || "Answer";
}

/** Does this answer contain anything we should render? */
export function answerIsMeaningful(answer) {
	return answerLabelPairs(answer).length > 0;
}

/** Keep declaration answers in their original object order, minus empties. */
export function sortedAnswers(declaration) {
	return Object.entries(declaration.answers || {}).filter(([, answer]) =>
		answerIsMeaningful(answer),
	);
}

/**
 * Fallback parent finder for when the spec could not be loaded.
 *
 * The spec tells us this properly through `question.followups`, so this is not
 * the "real" relationship model. It is here so the standalone viewer can still
 * make a decent attempt if someone is offline, using a forked spec URL that no
 * longer exists, or otherwise viewing a declaration without its spec.
 *
 * This looks simple, then immediately gets fiddly. `m7_complicated_detail`
 * looks like it belongs under `m7`, and `m4_1_urls` looks like it belongs under
 * `m4_1`. But `m4_1` is a real numbered sibling of `m4`, not a detail of it.
 *
 * So, as a fallback only, we look for the longest prefix followed by `_`, but ignore pure numeric
 * suffixes. In other words:
 *
 * - `m4_1_urls` -> parent is `m4_1`;
 * - `m7_complicated_detail` -> parent is `m7`;
 * - `m4_1` -> no parent, it is its own question.
 */
function findParentId(id, ids) {
	let best = null;
	for (const candidate of ids) {
		if (candidate === id) continue;
		if (!id.startsWith(`${candidate}_`)) continue;
		const suffix = id.slice(candidate.length + 1);
		if (/^\d+$/.test(suffix)) continue;
		if (!best || candidate.length > best.length) best = candidate;
	}
	return best;
}

function entryNodes(declaration) {
	return new Map(
		sortedAnswers(declaration).map(([fieldId, answer]) => [
			fieldId,
			{ fieldId, answer, details: [] },
		]),
	);
}

/**
 * Build a render tree using the spec's follow-up relationships.
 *
 * This is the preferred path. The declaration provides the answers, but the
 * spec tells us which questions own which follow-ups, and what order the root
 * questions appeared in.
 */
function buildEntriesFromSpec(declaration, specStructure) {
	const nodes = entryNodes(declaration);
	const childIds = new Set();

	for (const [fieldId, node] of nodes) {
		const parentId = specStructure.parentByQuestionId.get(fieldId);
		if (parentId && nodes.has(parentId)) {
			nodes.get(parentId).details.push(node);
			childIds.add(fieldId);
		}
	}

	const roots = [];
	const added = new Set();
	for (const fieldId of specStructure.rootQuestionIds) {
		if (!nodes.has(fieldId) || childIds.has(fieldId)) continue;
		roots.push(nodes.get(fieldId));
		added.add(fieldId);
	}

	// Anything not found in the loaded spec still deserves to be shown. This can
	// happen with old declarations, forked specs, or a local experiment. We leave
	// those in declaration order at the end rather than throwing them away.
	for (const fieldId of nodes.keys()) {
		if (childIds.has(fieldId) || added.has(fieldId)) continue;
		roots.push(nodes.get(fieldId));
	}

	return roots;
}

/**
 * Build a render tree from the declaration alone.
 *
 * This is the fallback path. It guesses follow-up ownership from ids because it
 * has no spec tree to consult. Good enough in a pinch; not what we use when the
 * spec is available.
 */
function buildEntriesFromDeclaration(declaration) {
	const nodes = entryNodes(declaration);
	const ids = [...nodes.keys()];
	const roots = [];
	for (const fieldId of ids) {
		const parentId = findParentId(fieldId, ids);
		if (parentId && nodes.has(parentId)) {
			nodes.get(parentId).details.push(nodes.get(fieldId));
		} else {
			roots.push(nodes.get(fieldId));
		}
	}
	return roots;
}

/**
 * Build the answer entries the renderer expects.
 */
export function buildEntries(declaration, specStructure = null) {
	if (specStructure) return buildEntriesFromSpec(declaration, specStructure);
	return buildEntriesFromDeclaration(declaration);
}

/**
 * Parse and do the most basic declaration shape check.
 *
 * Full validation happens against the JSON Schema later. This quick check is
 * just to avoid trying to render a random JSON object as a KeepRight
 * declaration.
 */
export function parseDeclarationJson(text) {
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error("That file is not valid JSON.");
	}
	if (!data || typeof data !== "object" || Array.isArray(data)) {
		throw new Error("A declaration must be a JSON object.");
	}
	if (!data.id || !data.createdAt || !data.spec || !data.answers) {
		throw new Error(
			"Missing required fields. Expected id, createdAt, spec and answers.",
		);
	}
	return data;
}

/**
 * Fallback display sections for the zine view.
 *
 * The spec is the better source of truth for section membership. These rules
 * only exist for the declaration-only fallback path.
 */
const SECTION_RULES = [
	{ id: "about", title: "About You", match: (key) => /^a\d/.test(key) },
	{
		id: "material",
		title: "The Material",
		match: (key) => /^m\d/.test(key) || key.startsWith("m"),
	},
	{ id: "keep", title: "Keep Right", match: (key) => key.startsWith("kr") },
	{ id: "copy", title: "Copy Right", match: (key) => key.startsWith("cr") },
	{
		id: "machine",
		title: "Machine Right",
		match: (key) => key.startsWith("mr"),
	},
];

function fallbackGroupForEntry(groups, entry) {
	const rule =
		SECTION_RULES.find((candidate) => candidate.match(entry.fieldId)) || null;
	return rule ? groups.get(rule.id) : groups.get("other");
}

function fallbackGroups() {
	const groups = new Map(
		SECTION_RULES.map((rule) => [rule.id, { ...rule, items: [] }]),
	);
	groups.set("other", {
		id: "other",
		title: "Other answers",
		items: [],
	});
	return groups;
}

/**
 * Group top-level entries into human-friendly sections.
 */
export function groupAnswers(declaration, specStructure = null) {
	const groups = specStructure
		? new Map(
			[...specStructure.groups.entries()].map(([id, group]) => [
				id,
				{ ...group, items: [] },
			]),
		)
		: fallbackGroups();
	groups.set("other", {
		id: "other",
		title: "Other answers",
		items: [],
	});

	for (const entry of buildEntries(declaration, specStructure)) {
		const section = specStructure?.sectionByQuestionId.get(entry.fieldId);
		const bucket = section
			? groups.get(section.id) || groups.get("other")
			: fallbackGroupForEntry(groups, entry);
		bucket.items.push(entry);
	}

	return [...groups.values()].filter((group) => group.items.length > 0);
}

/**
 * Format an ISO timestamp for people.
 *
 * If the date is odd, just return the original string. A slightly ugly date is
 * better than the viewer collapsing in a heap.
 */
export function formatDate(iso) {
	try {
		return new Intl.DateTimeFormat("en-GB", {
			dateStyle: "long",
			timeStyle: "short",
		}).format(new Date(iso));
	} catch {
		return iso;
	}
}
