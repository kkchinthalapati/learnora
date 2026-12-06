import { describe, expect, it } from "vitest";
import {
  bestTopicMatch,
  canonicalTopicKey,
  normaliseTopicKey,
  resolveTopicKeyForConcept,
  topicMatches,
} from "./topicKey";

describe("normaliseTopicKey", () => {
  it("lowercases, trims, collapses whitespace and strips punctuation", () => {
    expect(normaliseTopicKey("  Enzymes &  Kinetics! ")).toBe("enzymes kinetics");
    expect(normaliseTopicKey("Titration (acids/bases)")).toBe("titration acids bases");
  });
  it("returns an empty string for nothing useful", () => {
    expect(normaliseTopicKey("  --  ")).toBe("");
  });
});

describe("topicMatches", () => {
  it("matches equal keys and containment either way", () => {
    expect(topicMatches("Enzymes", "enzymes")).toBe(true);
    expect(topicMatches("AP Bio: Enzymes", "Enzymes")).toBe(true);
    expect(topicMatches("Enzymes", "Bio: enzymes and rates")).toBe(true);
    expect(topicMatches("Enzyme", "Enzymes")).toBe(true);
  });
  it("does not match unrelated or empty topics", () => {
    expect(topicMatches("Enzymes", "Titration")).toBe(false);
    expect(topicMatches("", "Titration")).toBe(false);
  });
});

describe("topicMatches — whole words", () => {
  it("does not match a short topic hidden inside a longer word", () => {
    expect(topicMatches("pH", "Photosynthesis")).toBe(false);
    expect(topicMatches("art", "Heart")).toBe(false);
  });
  it("still matches plurals and longer titles that contain the topic", () => {
    expect(topicMatches("Cells", "cell structure")).toBe(true);
    expect(topicMatches("Enzymes", "Enzymes and rates of reaction")).toBe(true);
  });
});

describe("bestTopicMatch", () => {
  const decks = ["Cell division", "Cell transport", "Specialised cells", "Enzymes and rates"];

  it("never lets one label feed several topics: a tie attributes nothing", () => {
    expect(bestTopicMatch("Cells", decks)).toBe(-1);
  });

  it("keeps the loose match when only one topic fits", () => {
    expect(bestTopicMatch("Enzymes", decks)).toBe(3);
  });

  it("prefers an exact title, then the closest overlap", () => {
    expect(bestTopicMatch("cell division!", decks)).toBe(0);
    expect(bestTopicMatch("Cell division", ["Cell division and mitosis", "Cell division"])).toBe(1);
    expect(bestTopicMatch("Specialised cell", decks)).toBe(2);
  });

  it("returns -1 for nothing or no match", () => {
    expect(bestTopicMatch("", decks)).toBe(-1);
    expect(bestTopicMatch("Photosynthesis", decks)).toBe(-1);
  });
});

describe("canonicalTopicKey & resolveTopicKeyForConcept", () => {
  it("normalises multi-word concepts across filler words, word ordering, accents and possessives", () => {
    expect(canonicalTopicKey("Conservation of mass")).toBe("conservation mass");
    expect(canonicalTopicKey("the mass conservation")).toBe("conservation mass");
    expect(canonicalTopicKey("The rule of hydrolysis")).toBe("hydrolysi");
    expect(canonicalTopicKey("Hydrolysis rule")).toBe("hydrolysi");
    expect(canonicalTopicKey("Le Châtelier's principle!")).toBe(
      canonicalTopicKey("le chatelier principle"),
    );
  });

  it("resolves canonical matches and unambiguous equivalent names without misattributing ties", () => {
    const candidates = [
      { key: "conservation of mass", label: "Conservation of mass" },
      { key: "cell division", label: "Cell division" },
      { key: "cell transport", label: "Cell transport" },
      { key: "fractions", label: "Equivalent fractions" },
    ];
    expect(resolveTopicKeyForConcept("Mass conservation", "conservation mass", candidates)).toBe(
      "conservation of mass",
    );
    expect(resolveTopicKeyForConcept("Equivalent fractions", "equivalent fractions", candidates)).toBe(
      "fractions",
    );
    expect(resolveTopicKeyForConcept("Cells", "cells", candidates)).toBeNull();
  });
});
