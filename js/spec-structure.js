/**
 * Spec loading and structure helpers for the declaration viewer.
 *
 * The declaration stores the answers. The spec stores the shape of the thing
 * that produced those answers: sections, groups, ordering, follow-up
 * relationships, and the "this appears if that was selected" logic.
 *
 * The viewer can render without the spec, because the declaration is
 * self-describing enough for that. But if we can load the matching spec, we
 * should. Guessing parent/child relationships from ids is a party trick; using
 * `question.followups` is the actual plan.
 */

function localText(value, locale = "en-GB") {
	if (value && typeof value === "object" && !Array.isArray(value)) {
		return String(value[locale] || value["en-GB"] || Object.values(value)[0] || "");
	}
	if (value === null || value === undefined) return "";
	return String(value);
}

function titleFor(item, locale) {
	return localText(item.title, locale);
}

function sectionTitle(section, locale) {
	return titleFor(section, locale) || section.id.replaceAll("_", " ");
}

function versionedSpecUrl(declaration) {
	const repo = declaration.spec?.repo;
	const specVersion = declaration.spec?.specVersion;
	if (!repo?.owner || !repo?.name || !repo?.ref || !specVersion) return "";
	return `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${repo.ref}/versions/spec.${specVersion}.json`;
}

function specUrlCandidates(declaration) {
	return [
		versionedSpecUrl(declaration),
		declaration.spec?.repo?.sourceUrl || "",
	].filter(Boolean);
}

/**
 * In-memory spec cache for this page session.
 *
 * Keyed by repo + specVersion when we have that (the usual case). Falls back
 * to the recorded source URL when we do not. Cleared on reload; fine for a demo
 * where someone is clicking through a pile of declarations from the same era.
 */
const specLoadCache = new Map();

function specCacheKey(declaration) {
	const repo = declaration.spec?.repo;
	const specVersion = declaration.spec?.specVersion;
	if (repo?.owner && repo?.name && repo?.ref && specVersion) {
		return `${repo.owner}/${repo.name}/${repo.ref}:spec:${specVersion}`;
	}
	const sourceUrl = repo?.sourceUrl || "";
	return sourceUrl ? `url:${sourceUrl}` : "";
}

/**
 * Fetch the spec that matches this declaration as closely as we can.
 *
 * The versioned file is preferred because `main/spec.json` can move on. If the
 * versioned file is not there (or somebody is using a fork that does things
 * differently), we try the recorded source URL next.
 */
export async function loadDeclarationSpec(declaration) {
	const cacheKey = specCacheKey(declaration);
	if (cacheKey && specLoadCache.has(cacheKey)) {
		return specLoadCache.get(cacheKey);
	}

	const candidates = specUrlCandidates(declaration);
	const errors = [];

	for (const url of candidates) {
		const urlCached = specLoadCache.get(`url:${url}`);
		if (urlCached?.ok) {
			if (cacheKey) {
				specLoadCache.set(cacheKey, urlCached);
			}
			return urlCached;
		}

		try {
			const response = await fetch(url, { cache: "force-cache" });
			if (!response.ok) {
				errors.push(`${url} (${response.status})`);
				continue;
			}
			const spec = await response.json();
			const result = { ok: true, spec, sourceUrl: url };
			specLoadCache.set(`url:${url}`, result);
			if (cacheKey) {
				specLoadCache.set(cacheKey, result);
			}
			return result;
		} catch (error) {
			errors.push(`${url} (${error.message || "failed"})`);
		}
	}

	const failure = {
		ok: false,
		spec: null,
		sourceUrl: "",
		message: errors.length
			? `Could not load the matching spec: ${errors.join("; ")}`
			: "This declaration does not include enough spec source information to load the spec.",
	};

	if (cacheKey) {
		specLoadCache.set(cacheKey, failure);
	}

	return failure;
}

function emptyGroup(section, locale) {
	return {
		id: section.id,
		title: sectionTitle(section, locale),
		items: [],
	};
}

function addQuestionIndexes(item, context, indexes) {
	if (item.kind !== "question") return;

	indexes.questionById.set(item.id, item);
	indexes.sectionByQuestionId.set(item.id, context.section);

	if (!context.parentQuestion) {
		indexes.rootQuestionIds.push(item.id);
	} else {
		indexes.parentByQuestionId.set(item.id, context.parentQuestion.id);
	}
}

function walkItems(items, context, indexes) {
	for (const item of items || []) {
		if (item.kind === "section") {
			const section = item;
			indexes.groups.set(section.id, emptyGroup(section, context.locale));
			walkItems(section.items || [], { ...context, section }, indexes);
			continue;
		}

		addQuestionIndexes(item, context, indexes);

		if (item.items) {
			walkItems(item.items, context, indexes);
		}

		if (item.followups) {
			walkItems(
				item.followups,
				{ ...context, parentQuestion: item },
				indexes,
			);
		}
	}
}

/**
 * Turn the spec tree into the lookups the viewer needs.
 *
 * The spec remains the source of truth for order and ownership. We are not
 * rendering all spec questions, only the ones answered in the declaration, but
 * this tells us where each answer belongs.
 */
export function buildSpecStructure(spec, declaration) {
	const locale =
		declaration.spec?.locale || spec.meta?.defaultLocale || "en-GB";
	const indexes = {
		locale,
		groups: new Map(),
		rootQuestionIds: [],
		questionById: new Map(),
		parentByQuestionId: new Map(),
		sectionByQuestionId: new Map(),
	};

	walkItems(spec.items || [], { locale, section: null, parentQuestion: null }, indexes);

	return indexes;
}
