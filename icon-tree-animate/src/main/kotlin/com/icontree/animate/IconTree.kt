package com.icontree.animate

import android.content.Context
import org.json.JSONObject

/** Icon identifiers are plain strings such as `"heart"`; see [iconIds] for the full list. */
typealias IconId = String

/** Visual style of an icon. */
enum class IconType {
    /** Stroke-only outline icons (all 946). */
    Outline,

    /** Outline plus a translucent fill under closed shapes (see [duotoneIconIds]). */
    Duotone,
}

/** Local icon index, search and loading. Nothing here touches the network. */
object IconTree {
    /** Directory inside the library's assets that holds the bundled icon JSON files. */
    internal const val ASSET_DIR = "icontree"

    internal const val ASSET_DIR_DUOTONE = "icontree-duotone"

    /** All bundled icon IDs. */
    val ids: List<IconId> get() = iconIds

    /** IDs that are also available as [IconType.Duotone]. */
    val duotoneIds: List<IconId> get() = duotoneIconIds

    /** IDs available for the given [type]. */
    fun idsFor(type: IconType): List<IconId> = if (type == IconType.Duotone) duotoneIconIds else iconIds

    internal fun assetPath(id: IconId, type: IconType = IconType.Outline): String =
        "${if (type == IconType.Duotone) ASSET_DIR_DUOTONE else ASSET_DIR}/$id.json"

    /**
     * Returns icon IDs containing any query term (case-insensitive). Commas and whitespace both
     * separate terms, matching `npx icontree search`.
     */
    fun search(query: String, type: IconType = IconType.Outline): List<IconId> {
        val terms = query.trim().lowercase().split(Regex("[\\s,]+")).filter { it.isNotEmpty() }
        if (terms.isEmpty()) return emptyList()
        return idsFor(type).filter { id ->
            val normalized = id.lowercase()
            terms.any { normalized.contains(it) }
        }
    }

    /** Loads the raw (uncolored) Lottie JSON for [id], or null when the ID is unknown. Blocking I/O. */
    fun loadRaw(context: Context, id: IconId, type: IconType = IconType.Outline): JSONObject? {
        return runCatching {
            context.applicationContext.assets.open(assetPath(id, type)).use {
                JSONObject(it.readBytes().toString(Charsets.UTF_8))
            }
        }.getOrNull()
    }

    /** Loads [id] and recolors it to [color] (hex), memoized. Null when the ID is unknown. Blocking. */
    fun loadRecolored(context: Context, id: IconId, color: String, type: IconType = IconType.Outline): JSONObject? =
        loadRaw(context, id, type)?.let { getRecoloredLottie(if (type == IconType.Duotone) "duotone/$id" else id, it, color) }
}
