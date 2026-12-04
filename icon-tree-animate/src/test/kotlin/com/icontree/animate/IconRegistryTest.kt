package com.icontree.animate

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class IconRegistryTest {
    // Gradle runs unit tests with the module directory as the working directory.
    private val iconDir = File("../icons")

    @Test fun registryMatchesIconFolder() {
        val onDisk = iconDir.listFiles { f -> f.name.endsWith(".json") }!!
            .map { it.name.replace(Regex("(\\.json)+$"), "") }
        assertEquals(946, onDisk.size)
        assertEquals(onDisk.toSet(), iconIds.toSet())
        assertEquals(iconIds.size, iconIds.toSet().size)
    }

    @Test fun everyIconIsValidLottie() {
        for (id in iconIds) {
            val json = JSONObject(File(iconDir, "$id.json").readText())
            assertTrue("$id has no layers", json.has("layers"))
        }
    }

    @Test fun searchMatchesAnyTermLikeCli() {
        val hits = IconTree.search("arrow right")
        assertTrue("arrow-right" in hits)
        assertTrue("heart" in IconTree.search("heart,star"))
        assertTrue("star" in IconTree.search("heart,star"))
        assertTrue(IconTree.search("zzzz-no-such-icon").isEmpty())
        assertTrue(IconTree.search("  ").isEmpty())
        assertTrue("HEART" !in hits && "heart" in IconTree.search("HEART"))
    }

    private val duoDir = File("../icons-duotone")

    @Test fun duotoneRegistryMatchesFolderAndIsSubsetOfOutline() {
        val onDisk = duoDir.listFiles { f -> f.name.endsWith(".json") }!!
            .map { it.name.replace(Regex("(\\.json)+$"), "") }
        assertEquals(651, onDisk.size)
        assertEquals(onDisk.toSet(), duotoneIconIds.toSet())
        assertTrue(iconIds.toSet().containsAll(duotoneIconIds))
        assertTrue("heart" in duotoneIconIds)
        assertTrue("login" !in duotoneIconIds)
    }

    @Test fun everyDuotoneIconHasStrokeAndFillAndRecolors() {
        for (id in duotoneIconIds) {
            val text = File(duoDir, "$id.json").readText()
            assertTrue("$id missing fill/stroke", text.contains("\"ty\":\"fl\"") && text.contains("\"ty\":\"st\""))
            val out = recolorLottie(JSONObject(text), "#ff0000").toString()
            assertTrue("$id recolor failed", out.contains("[1,0,0,1]"))
        }
    }

    @Test fun typeAwareHelpers() {
        assertEquals("icontree/heart.json", IconTree.assetPath("heart"))
        assertEquals("icontree-duotone/heart.json", IconTree.assetPath("heart", IconType.Duotone))
        assertTrue("login" in IconTree.search("login"))
        assertTrue(IconTree.search("login", IconType.Duotone).isEmpty())
        assertEquals(651, IconTree.idsFor(IconType.Duotone).size)
    }
}
