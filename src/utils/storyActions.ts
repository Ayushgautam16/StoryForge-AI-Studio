import { LanguageBlend, LocalizeResponsePayload, StoryFolder } from '../types';

/**
 * Count words in a string
 */
export function countWords(str: string): number {
  if (!str) return 0;
  return str.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Download text content as a UTF-8 .txt file
 */
export function downloadTextFile(filename: string, content: string): void {
  if (!content) return;
  const safeName = filename.replace(/[^a-zA-Z0-9\u0900-\u097F._-]+/g, '_');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.txt') ? safeName : `${safeName}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Merge newly discovered characters and terms into a story folder
 */
export function mergeDiscoveredEntities(
  story: StoryFolder,
  discovered?: LocalizeResponsePayload['discoveredEntities']
): { updatedStory: StoryFolder; discoveredCount: number } {
  if (!discovered) {
    return { updatedStory: story, discoveredCount: 0 };
  }

  let updatedStory = { ...story };
  let discoveredCount = 0;

  if (Array.isArray(discovered.characters) && discovered.characters.length > 0) {
    const existingChars = [...(updatedStory.characters || (updatedStory as any).characterLocations || [])];
    for (const newChar of discovered.characters) {
      if (!newChar.originalName) continue;
      const exists = existingChars.some(
        c => (c.originalName || '').toLowerCase() === newChar.originalName.toLowerCase()
      );
      if (!exists) {
        existingChars.push({
          id: `cl-auto-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          originalName: newChar.originalName,
          newName: newChar.suggestedName || newChar.originalName,
          personality: 'Auto-detected from chapter narrative',
          role: newChar.role || 'Supporting Character',
          voiceNotes: newChar.voiceNotes || 'Natural dialogue delivery',
          type: 'character',
          isAuto: true,
          updatedAt: new Date().toISOString(),
        });
        discoveredCount++;
      }
    }
    updatedStory.characters = existingChars;
  }

  if (Array.isArray(discovered.terms) && discovered.terms.length > 0) {
    const existingRules = [...(updatedStory.rulebook1 || [])];
    for (const newTerm of discovered.terms) {
      if (!newTerm.originalTerm) continue;
      const exists = existingRules.some(
        r => (r.keyword || (r as any).term || '').toLowerCase() === newTerm.originalTerm.toLowerCase()
      );
      if (!exists) {
        existingRules.push({
          id: `rb1-auto-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          keyword: newTerm.originalTerm,
          translation: newTerm.localizedTerm || newTerm.originalTerm,
          contextNotes: newTerm.notes || 'Auto-extracted from chapter rewrite',
          isAuto: true,
          updatedAt: new Date().toISOString(),
        });
        discoveredCount++;
      }
    }
    updatedStory.rulebook1 = existingRules;
  }

  if (discoveredCount > 0) {
    updatedStory.updatedAt = new Date().toISOString();
  }

  return { updatedStory, discoveredCount };
}

/**
 * Call /api/localize with the active StoryFolder's rules and characters
 */
export async function localizeChapterApi(params: {
  text: string;
  language?: LanguageBlend;
  minWords?: number;
  story: StoryFolder;
  customApiKey?: string;
}): Promise<{
  data: LocalizeResponsePayload;
  updatedStory: StoryFolder;
  discoveredCount: number;
}> {
  const { text, language = 'natural_mix', minWords = 350, story, customApiKey } = params;
  const characters = story.characters || (story as any).characterLocations || [];

  const res = await fetch('/api/localize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      language,
      minWords,
      storyTitle: story.title,
      rulebook1: story.rulebook1 || [],
      rulebook2: story.rulebook2 || [],
      customRulebooks: story.customRulebooks || [],
      characters,
      characterLocations: characters,
      customApiKey,
    }),
  });

  if (!res.ok) {
    throw new Error(`Localization failed with status: ${res.status}`);
  }

  const data: LocalizeResponsePayload = await res.json();
  const { updatedStory, discoveredCount } = mergeDiscoveredEntities(story, data.discoveredEntities);

  return { data, updatedStory, discoveredCount };
}

/**
 * Call /api/suggest-entity to auto-generate a localized replacement & note
 */
export async function suggestEntityLocalization(params: {
  original: string;
  entryType: 'rule' | 'character' | 'location';
  story: StoryFolder;
  category?: string;
  customApiKey?: string;
}): Promise<{ suggested: string; notes: string }> {
  const { original, entryType, story, category, customApiKey } = params;

  const res = await fetch('/api/suggest-entity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      original,
      entryType,
      storyTitle: story.title,
      genre: story.genre,
      category,
      customApiKey,
    }),
  });

  if (!res.ok) {
    throw new Error(`Auto-suggest failed with status: ${res.status}`);
  }

  return await res.json();
}
