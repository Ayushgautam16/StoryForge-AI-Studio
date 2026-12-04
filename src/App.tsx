import React, { useState, useEffect, useRef } from 'react';
import { StoryFolder, AppSettings, ChapterHistory, BatchQueueItem, LanguageBlend } from './types';
import { localizeChapterApi } from './utils/storyActions';
import { 
  loadStories, 
  saveStories, 
  getActiveStoryId, 
  setActiveStoryId, 
  loadSettings, 
  saveSettings,
  syncWithCloudStories,
  deleteStoryFromCloud,
  INITIAL_STORIES
} from './utils/storage';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import { MasterLibrary } from './components/MasterLibrary';
import { StorySubLibrary } from './components/StorySubLibrary';
import { BackgroundBatch } from './components/BackgroundBatch';
import { ScanAudit } from './components/ScanAudit';
import { SettingsModal } from './components/SettingsModal';

export default function App() {
  const [stories, setStories] = useState<StoryFolder[]>(() => loadStories());
  const [activeStoryId, setActiveStoryIdState] = useState<string>(() => getActiveStoryId());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  
  // Navigation tabs
  const [activeTab, setActiveTab] = useState<'dashboard' | 'library' | 'sublibrary' | 'batch' | 'audit'>('dashboard');
  const [selectedSubLibraryStory, setSelectedSubLibraryStory] = useState<StoryFolder | null>(null);
  const [subLibraryInitialTab, setSubLibraryInitialTab] = useState<'rulebook1' | 'rulebook2' | 'characters' | 'history'>('rulebook1');

  // Shared state for Scan & Audit jump
  const [scanAuditData, setScanAuditData] = useState<{ source: string; output: string }>({
    source: '',
    output: '',
  });

  // Shared Batch Queue lifted to App so any screen can Send to Batch and run in background
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [batchDiscoveredCount, setBatchDiscoveredCount] = useState(0);
  const isBatchRunningRef = useRef(false);

  // Chapter loaded from Sub-Library History into Dashboard Studio
  const [loadedChapter, setLoadedChapter] = useState<(ChapterHistory & { loadToken: number }) | null>(null);

  // Modals & Sidebar
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isNewFolderModalOpen, setIsNewFolderModalOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const hasHydratedCloudRef = useRef(false);

  // Sync to localStorage & cloud (avoid overwriting cloud on very first mount before cloud fetch finishes)
  useEffect(() => {
    saveStories(stories, hasHydratedCloudRef.current);
  }, [stories]);

  // Initial cloud sync
  useEffect(() => {
    syncWithCloudStories().then(({ stories: cloudStories, source }) => {
      hasHydratedCloudRef.current = true;
      if (source === 'cloud' && cloudStories.length > 0) {
        setStories(cloudStories);
      }
    });
  }, []);

  useEffect(() => {
    setActiveStoryId(activeStoryId);
  }, [activeStoryId]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Active story reference
  const activeStory = stories.find(s => s.id === activeStoryId) || stories[0] || INITIAL_STORIES[0];

  // Handler to update a story
  const handleUpdateStory = (updatedStory: StoryFolder) => {
    setStories(prev => prev.map(s => s.id === updatedStory.id ? updatedStory : s));
    if (selectedSubLibraryStory?.id === updatedStory.id) {
      setSelectedSubLibraryStory(updatedStory);
    }
  };

  // Handler to set active story
  const handleSetActiveStory = (id: string) => {
    setActiveStoryIdState(id);
  };

  // Handler to open Sub-Library
  const handleOpenSubLibrary = (story: StoryFolder, tab: 'rulebook1' | 'rulebook2' | 'characters' | 'history' = 'rulebook1') => {
    setSelectedSubLibraryStory(story);
    setSubLibraryInitialTab(tab);
    setActiveTab('sublibrary');
  };

  // Create new Story Folder
  const handleCreateNewStory = (newStoryData: Omit<StoryFolder, 'id' | 'createdAt' | 'updatedAt' | 'rulebook1' | 'rulebook2' | 'characters' | 'history'>) => {
    const newFolder: StoryFolder = {
      ...newStoryData,
      id: `story-${Date.now()}`,
      rulebook1: [
        {
          id: `rb1-${Date.now()}-1`,
          keyword: 'Realm Break',
          translation: 'सीमा भंग / दिव्य उत्थान',
          contextNotes: 'Spiritual breakthrough sequence.',
          isAuto: false,
          updatedAt: new Date().toISOString(),
        }
      ],
      rulebook2: [
        {
          id: `rb2-${Date.now()}-1`,
          keyword: 'Pacing & Suspense',
          translation: 'Stretch dramatic action scenes with sensory beats.',
          contextNotes: 'Show the chill of death and shivering blade vibrations.',
          category: 'Pacing & Suspense',
          isAuto: false,
          updatedAt: new Date().toISOString(),
        }
      ],
      characters: [
        {
          id: `cl-${Date.now()}-1`,
          originalName: 'Protagonist',
          newName: 'वीर (Veer)',
          personality: 'Bold, strategic, unwavering.',
          role: 'Main Lead',
          voiceNotes: 'Determined, natural conversational Hindi.',
          type: 'character',
          isAuto: false,
          updatedAt: new Date().toISOString(),
        }
      ],
      history: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setStories(prev => [newFolder, ...prev]);
    setActiveStoryIdState(newFolder.id);
  };

  // Delete story folder
  const handleDeleteStory = (storyId: string) => {
    const remaining = stories.filter(s => s.id !== storyId);
    if (remaining.length > 0) {
      hasHydratedCloudRef.current = true;
      setStories(remaining);
      deleteStoryFromCloud(storyId);
      if (activeStoryId === storyId) {
        setActiveStoryIdState(remaining[0].id);
      }
    }
  };

  // Navigate to Scan & Audit from Dashboard or Batch
  const handleNavigateToScanAudit = (source: string, output: string) => {
    setScanAuditData({ source, output });
    setActiveTab('audit');
  };

  // True Background Batch Workflow Runner (keeps executing across all tabs)
  const handleRunBatchItems = async (itemsSnapshot: BatchQueueItem[], forceAll = false) => {
    if (isBatchRunningRef.current || itemsSnapshot.length === 0) return;
    isBatchRunningRef.current = true;
    setIsProcessingBatch(true);

    let totalAutoDiscovered = 0;
    let workingStory: StoryFolder = { ...activeStory };

    try {
      for (let i = 0; i < itemsSnapshot.length; i++) {
        const item = itemsSnapshot[i];
        if (!forceAll && item.status === 'completed') continue;

        try {
          // Step 1: Story & Rules Loaded
          setBatchQueue(prev =>
            prev.map(q =>
              q.id === item.id
                ? { ...q, status: 'processing', progress: 20, currentStep: 1, stepLabel: 'Step 1: Rules Loaded', error: undefined }
                : q
            )
          );
          await new Promise(r => setTimeout(r, 350));

          // Step 2: Character & Tone Mapping
          setBatchQueue(prev =>
            prev.map(q =>
              q.id === item.id
                ? { ...q, progress: 45, currentStep: 2, stepLabel: 'Step 2: Character & Tone Mapping' }
                : q
            )
          );
          await new Promise(r => setTimeout(r, 350));

          // Step 3: Novelist Rewrite (+100-150)
          setBatchQueue(prev =>
            prev.map(q =>
              q.id === item.id
                ? { ...q, progress: 70, currentStep: 3, stepLabel: 'Step 3: Novelist Rewrite (+100-150)' }
                : q
            )
          );

          const { data, updatedStory, discoveredCount } = await localizeChapterApi({
            text: item.sourceText,
            language: item.language,
            minWords: item.minWords,
            story: workingStory,
            customApiKey: settings.geminiApiKey,
          });

          totalAutoDiscovered += discoveredCount;

          // Step 4: Self-Audit & Save to History
          setBatchQueue(prev =>
            prev.map(q =>
              q.id === item.id
                ? { ...q, progress: 90, currentStep: 4, stepLabel: 'Step 4: Self-Audit & Save' }
                : q
            )
          );
          await new Promise(r => setTimeout(r, 250));

          const existingHistory = [...(updatedStory.history || (workingStory as any).savedChapters || [])];
          const matchIdx = existingHistory.findIndex(
            h => h.title === item.chapterTitle && h.sourceText === item.sourceText
          );
          const chapterRecord: ChapterHistory = {
            id: matchIdx >= 0 ? existingHistory[matchIdx].id : `batch-ch-${Date.now()}-${item.chapterNumber}`,
            chapterNumber: item.chapterNumber,
            title: item.chapterTitle,
            sourceText: item.sourceText,
            outputText: data.localizedText,
            wordCount: data.outputWordCount || 420,
            timestamp: new Date().toISOString(),
            minWords: item.minWords,
            language: item.language,
            changesSummary: data.changesSummary || 'Batch localized with Master Novelist engine.',
            auditIssuesCount: data.auditIssues?.length || 0,
          };

          if (matchIdx >= 0) {
            existingHistory[matchIdx] = chapterRecord;
          } else {
            existingHistory.unshift(chapterRecord);
          }

          workingStory = {
            ...updatedStory,
            history: existingHistory,
            updatedAt: new Date().toISOString(),
          };
          handleUpdateStory(workingStory);

          setBatchQueue(prev =>
            prev.map(q =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'completed',
                    progress: 100,
                    currentStep: 4,
                    stepLabel: 'Completed & Saved',
                    localizedText: data.localizedText,
                    outputWordCount: data.outputWordCount || 420,
                    discoveredEntitiesCount: discoveredCount,
                  }
                : q
            )
          );
        } catch (err: any) {
          setBatchQueue(prev =>
            prev.map(q =>
              q.id === item.id
                ? { ...q, status: 'error', progress: 100, stepLabel: 'Error', error: err?.message || 'Batch error' }
                : q
            )
          );
        }
      }
    } finally {
      setBatchDiscoveredCount(prev => prev + totalAutoDiscovered);
      isBatchRunningRef.current = false;
      setIsProcessingBatch(false);
    }
  };

  // Send one or more chapters to Background Batch Queue
  const handleSendToBatch = (
    items: Array<{
      chapterNumber?: number;
      chapterTitle?: string;
      sourceText: string;
      minWords?: number;
      language?: LanguageBlend;
    }>,
    navigateToBatch = true
  ) => {
    const validItems = items.filter(it => it.sourceText && it.sourceText.trim());
    if (validItems.length === 0) return;

    setBatchQueue(prev => {
      const startNum = prev.length > 0 ? Math.max(...prev.map(q => q.chapterNumber)) + 1 : 1;
      const newQueueItems: BatchQueueItem[] = validItems.map((it, idx) => {
        const chNum = it.chapterNumber ?? startNum + idx;
        return {
          id: `batch-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          chapterNumber: chNum,
          chapterTitle: it.chapterTitle || `Chapter ${chNum}: ${activeStory.title}`,
          sourceText: it.sourceText,
          minWords: it.minWords || 350,
          language: it.language || 'natural_mix',
          status: 'queued',
          progress: 0,
        };
      });
      return [...prev, ...newQueueItems];
    });

    if (navigateToBatch) {
      setActiveTab('batch');
    }
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex font-sans">
      
      {/* Left Navigation Sidebar */}
      <Sidebar
        activeTab={activeTab}
        activeStory={activeStory}
        onSelectHome={() => setActiveTab('dashboard')}
        onSelectAllProjects={() => {
          setSelectedSubLibraryStory(null);
          setActiveTab('library');
        }}
        onSelectOwnStory={() => handleOpenSubLibrary(activeStory, 'rulebook1')}
        onOpenSettings={() => setIsSettingsOpen(true)}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Right Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col pb-16 md:pb-6">

        {/* Top Header with TubeGen branding & Active Story Selector */}
        <Header
          activeTab={activeTab}
          onSelectTab={(tab) => {
            if (tab === 'library') {
              setSelectedSubLibraryStory(null);
            }
            setActiveTab(tab);
          }}
          stories={stories}
          activeStoryId={activeStoryId}
          onSelectActiveStory={handleSetActiveStory}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenNewFolderModal={() => {
            setActiveTab('library');
            setIsNewFolderModalOpen(true);
          }}
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
          isBatchRunning={isProcessingBatch}
          batchCompletedCount={batchQueue.filter(q => q.status === 'completed').length}
          batchTotalCount={batchQueue.length}
        />

        {/* Main Content Area */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5">
        
        {/* TAB 1: DASHBOARD (WORKSPACE) */}
        {activeTab === 'dashboard' && (
          <DashboardWorkspace
            stories={stories}
            activeStory={activeStory}
            onSelectActiveStory={handleSetActiveStory}
            onUpdateStory={handleUpdateStory}
            onOpenSubLibrary={(tab) => handleOpenSubLibrary(activeStory, tab)}
            onNavigateToScanAudit={handleNavigateToScanAudit}
            onSendToBatch={handleSendToBatch}
            loadedChapter={loadedChapter}
            customApiKey={settings.geminiApiKey}
          />
        )}

        {/* TAB 2: MASTER LIBRARY (FOLDERS GRID) */}
        {activeTab === 'library' && (
          <MasterLibrary
            stories={stories}
            activeStoryId={activeStoryId}
            onSelectStoryFolder={(story, tab) => handleOpenSubLibrary(story, tab)}
            onSetActiveStory={handleSetActiveStory}
            onCreateNewStory={handleCreateNewStory}
            onDeleteStory={handleDeleteStory}
            onUpdateStory={handleUpdateStory}
            onSendToBatch={handleSendToBatch}
            onGoToDashboard={() => setActiveTab('dashboard')}
            customApiKey={settings.geminiApiKey}
          />
        )}

        {/* SUB-LIBRARY ("LIBRARY INSIDE LIBRARY") */}
        {activeTab === 'sublibrary' && selectedSubLibraryStory && (
          <StorySubLibrary
            story={stories.find(s => s.id === selectedSubLibraryStory.id) || selectedSubLibraryStory}
            onUpdateStory={handleUpdateStory}
            onBackToMasterLibrary={() => {
              setSelectedSubLibraryStory(null);
              setActiveTab('library');
            }}
            initialTab={subLibraryInitialTab}
            onLoadChapterIntoDashboard={(chapter: ChapterHistory) => {
              handleSetActiveStory(selectedSubLibraryStory.id);
              setLoadedChapter({ ...chapter, loadToken: Date.now() });
              setActiveTab('dashboard');
            }}
            onSendToBatch={handleSendToBatch}
            onGoToDashboard={() => setActiveTab('dashboard')}
            customApiKey={settings.geminiApiKey}
          />
        )}

        {/* TAB 3: BACKGROUND BATCH */}
        {activeTab === 'batch' && (
          <BackgroundBatch
            activeStory={activeStory}
            queue={batchQueue}
            setQueue={setBatchQueue}
            isProcessingBatch={isProcessingBatch}
            newDiscoveredCount={batchDiscoveredCount}
            onRunBatch={(items, forceAll) => handleRunBatchItems(items, forceAll)}
            onOpenHistory={() => handleOpenSubLibrary(activeStory, 'history')}
            onNavigateToScanAudit={handleNavigateToScanAudit}
          />
        )}

        {/* TAB 4: SCAN & AUDIT */}
        {activeTab === 'audit' && (
          <ScanAudit
            activeStory={activeStory}
            initialSource={scanAuditData.source}
            initialOutput={scanAuditData.output}
            onUpdateStory={handleUpdateStory}
            onOpenHistory={() => handleOpenSubLibrary(activeStory, 'history')}
            onSendToBatch={handleSendToBatch}
            onBackToStudio={() => setActiveTab('dashboard')}
            customApiKey={settings.geminiApiKey}
          />
        )}

        </main>

      </div>

      {/* Settings Modal (Gemini/Claude Key, Parameters & JSON Backup/Restore) */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={(newSettings) => setSettings(newSettings)}
        onReloadStories={() => setStories(loadStories())}
      />

    </div>
  );
}
