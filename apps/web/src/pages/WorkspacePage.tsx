import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  ListTree,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  DOCUMENT_TEMPLATES,
  getDocumentTemplate,
  inspectRescueDocumentQuality,
  listModelsForProvider,
  parseAndValidateRescueDocument,
  rescueDocumentToPlainText,
  type AIProviderId,
  type DocumentTemplateId,
  type RescueBlock,
  type RescueDocument,
} from '@academic-rescue/shared';
import {
  backend,
  extractEdgeFunctionError,
  getActiveSession,
  invokeLambda,
  isValidGoogleClassroomUrl,
  type AIGenerationRow,
  type AssignmentRow,
  type AssignmentSourceRow,
  type CourseRow,
} from '../lib/backend';
import {
  buildFallbackRescueDocument,
  generateDocxBlob,
  generatePdfBlob,
  getPlainTextExport,
  sanitizeExportFilename,
  triggerBrowserDownload,
} from '../lib/documentExport';
import {
  fetchAISettings,
  refineDocumentSection,
  type MaskedProviderConnection,
  type SectionRefineAction,
} from '../lib/ai/client';
import { isAssignmentSubmitted } from '../lib/assignmentUtils';
import { LiveCountdown } from '../components/LiveCountdown';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

type ExportFormatOption = 'DOCX' | 'PDF' | 'TEXT';

export function WorkspacePage() {
  const { assignmentId } = useParams<{ assignmentId: string }>();
  const [searchParams] = useSearchParams();
  const isPracticeMode = searchParams.get('practice') === '1';

  const [assignment, setAssignment] = useState<AssignmentRow | null>(null);
  const [course, setCourse] = useState<CourseRow | null>(null);
  const [generation, setGeneration] = useState<AIGenerationRow | null>(null);
  const [rescueDoc, setRescueDoc] = useState<RescueDocument | null>(null);
  const [sources, setSources] = useState<AssignmentSourceRow[]>([]);

  const [aiConnections, setAiConnections] = useState<MaskedProviderConnection[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>('gemini');
  const [selectedModel, setSelectedModel] = useState<string>('gemini-3.5-flash-lite');
  const [templateId, setTemplateId] = useState<DocumentTemplateId>('academic_essay');
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);

  const [showAddSource, setShowAddSource] = useState(false);
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceEvidence, setSourceEvidence] = useState('');
  const [addingSource, setAddingSource] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<ExportFormatOption>('DOCX');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [refiningAction, setRefiningAction] = useState<SectionRefineAction | null>(null);
  const [exporting, setExporting] = useState(false);
  const [markingSubmitted, setMarkingSubmitted] = useState(false);
  const [submissionPageOpened, setSubmissionPageOpened] = useState(false);

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const saveTimerRef = useRef<number | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!assignmentId) {
      setErrorMessage('Missing assignment ID.');
      setLoading(false);
      return;
    }

    setErrorMessage(null);

    const { data: assignRaw, error: assignError } = await backend
      .from('assignments')
      .select('*')
      .eq('id', assignmentId)
      .maybeSingle();

    const assignData = assignRaw as AssignmentRow | null;
    if (assignError || !assignData) {
      setErrorMessage(assignError?.message || 'Assignment not found.');
      setLoading(false);
      return;
    }

    setAssignment(assignData);

    const [courseRes, genRes, sourcesRes] = await Promise.all([
      backend.from('courses').select('*').eq('id', assignData.course_id).maybeSingle(),
      backend
        .from('ai_generations')
        .select('*')
        .eq('assignment_id', assignData.id)
        .maybeSingle(),
      backend
        .from('assignment_sources')
        .select('*')
        .eq('assignment_id', assignData.id)
        .order('created_at', { ascending: true }),
    ]);

    const loadedCourse = (courseRes.data as CourseRow | null) ?? null;
    const loadedGen = (genRes.data as AIGenerationRow | null) ?? null;
    setCourse(loadedCourse);
    setGeneration(loadedGen);
    setSources((sourcesRes.data as AssignmentSourceRow[] | null) ?? []);

    if (loadedGen) {
      if (loadedGen.template_id && loadedGen.template_id in DOCUMENT_TEMPLATES) {
        setTemplateId(loadedGen.template_id as DocumentTemplateId);
      }

      const validated = parseAndValidateRescueDocument(loadedGen.structured_content);
      if (validated) {
        setRescueDoc(validated);
        setActiveSectionId((prev) => prev ?? validated.sections[0]?.id ?? null);
        if (validated.format === 'PDF') setSelectedFormat('PDF');
        else if (validated.format === 'TEXT' || validated.format === 'CODE') {
          setSelectedFormat('TEXT');
        } else {
          setSelectedFormat('DOCX');
        }
      } else {
        const rawText = loadedGen.edited_content ?? loadedGen.generated_content ?? '';
        if (rawText.trim().length > 0) {
          const fallback = buildFallbackRescueDocument(
            assignData.title,
            rawText,
            loadedCourse?.name ?? null,
          );
          setRescueDoc(fallback);
          setActiveSectionId(fallback.sections[0]?.id ?? null);
        }
      }
    }

    try {
      const aiSettings = await fetchAISettings();
      setAiConnections(aiSettings.connections);
      setSelectedProvider(aiSettings.preferences.preferred_ai_provider);
      setSelectedModel(aiSettings.preferences.preferred_ai_model);
    } catch {
      // Fall back to default built-in Gemini
    }

    setLoading(false);
  }, [assignmentId]);

  useEffect(() => {
    void loadWorkspace();
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [loadWorkspace]);

  function scheduleSave(nextDoc: RescueDocument, nextTemplateId = templateId) {
    setRescueDoc(nextDoc);
    if (!generation) return;

    setSaveState('saving');
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = window.setTimeout(async () => {
      const serializedText = rescueDocumentToPlainText(nextDoc);
      const { error } = await backend
        .from('ai_generations')
        .update({
          structured_content: nextDoc,
          edited_content: serializedText,
          template_id: nextTemplateId,
        })
        .eq('id', generation.id);

      if (error) {
        setErrorMessage(`Auto-save failed: ${error.message}`);
        setSaveState('idle');
        return;
      }

      if (assignment && assignment.system_state === 'DRAFT_READY') {
        await backend
          .from('assignments')
          .update({ system_state: 'UNDER_REVIEW' })
          .eq('id', assignment.id);
        setAssignment((prev) => (prev ? { ...prev, system_state: 'UNDER_REVIEW' } : prev));
      }

      setSaveState('saved');
    }, 800);
  }

  function updateSectionHeading(sectionIdx: number, heading: string) {
    if (!rescueDoc) return;
    const nextSections = rescueDoc.sections.map((sec, idx) =>
      idx === sectionIdx ? { ...sec, heading } : sec,
    );
    scheduleSave({ ...rescueDoc, sections: nextSections });
  }

  function updateBlock(sectionIdx: number, blockIdx: number, nextBlock: RescueBlock) {
    if (!rescueDoc) return;
    const nextSections = rescueDoc.sections.map((sec, sIdx) => {
      if (sIdx !== sectionIdx) return sec;
      const nextBlocks = sec.blocks.map((b, bIdx) => (bIdx === blockIdx ? nextBlock : b));
      return { ...sec, blocks: nextBlocks };
    });
    scheduleSave({ ...rescueDoc, sections: nextSections });
  }

  async function handleGenerateOrRegenerate() {
    if (!assignment) return;
    if (generation?.edited_content) {
      const confirmed = window.confirm(
        'Regenerating will replace your edited draft with a newly generated document. Continue?',
      );
      if (!confirmed) return;
    }

    setGenerating(true);
    setErrorMessage(null);
    setToastMessage(null);

    try {
      const { data, error } = await invokeLambda<{
        success?: boolean;
        provider?: string;
        model?: string;
      }>('generate-rescue', {
        assignment_id: assignment.id,
        practice_mode: isPracticeMode || isAssignmentSubmitted(assignment),
        provider_override: selectedProvider,
        model_override: selectedModel,
        template_id: templateId,
      });

      if (error || data?.error) {
        setErrorMessage(
          await extractEdgeFunctionError(error, data, 'Failed to generate rescue draft.'),
        );
        return;
      }

      await loadWorkspace();
      setToastMessage(
        `Generated structured draft using ${data?.provider ?? selectedProvider} (${data?.model ?? selectedModel}).`,
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleRefineSection(action: SectionRefineAction) {
    if (!assignment || !rescueDoc || !activeSectionId) return;
    setRefiningAction(action);
    setErrorMessage(null);
    setToastMessage(null);

    try {
      const updatedDoc = await refineDocumentSection({
        assignmentId: assignment.id,
        sectionId: activeSectionId,
        action,
        currentDocument: rescueDoc,
        providerOverride: selectedProvider,
        modelOverride: selectedModel,
      });
      setRescueDoc(updatedDoc);
      setToastMessage('Section updated while preserving the rest of your document.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Section refinement failed.');
    } finally {
      setRefiningAction(null);
    }
  }

  async function handleAddSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignment || !sourceTitle.trim()) return;
    setAddingSource(true);
    setErrorMessage(null);

    const session = await getActiveSession();
    if (!session) {
      setAddingSource(false);
      return;
    }

    let domain: string | null = null;
    if (sourceUrl.trim()) {
      try {
        domain = new URL(sourceUrl.trim()).hostname;
      } catch {
        setErrorMessage('Please enter a valid source URL (e.g. https://...).');
        setAddingSource(false);
        return;
      }
    }

    const { data, error } = await backend
      .from('assignment_sources')
      .insert({
        user_id: session.user.id,
        assignment_id: assignment.id,
        title: sourceTitle.trim(),
        url: sourceUrl.trim() || null,
        publisher_domain: domain,
        extracted_evidence: sourceEvidence.trim() || null,
        verification_status: 'user_supplied',
      })
      .select('*')
      .single();

    if (error) {
      setErrorMessage(`Failed to add source: ${error.message}`);
    } else if (data) {
      setSources((prev) => [...prev, data as AssignmentSourceRow]);
      setSourceTitle('');
      setSourceUrl('');
      setSourceEvidence('');
      setShowAddSource(false);
    }
    setAddingSource(false);
  }

  async function handleDeleteSource(sourceId: string) {
    const { error } = await backend
      .from('assignment_sources')
      .delete()
      .eq('id', sourceId);
    if (!error) {
      setSources((prev) => prev.filter((s) => s.id !== sourceId));
    }
  }

  async function handleDownloadAndOpenClassroom() {
    if (!assignment || !rescueDoc || exporting) return;
    if (rescueDoc.sections.length === 0) {
      setErrorMessage('Document has no sections to export.');
      return;
    }

    setExporting(true);
    setErrorMessage(null);
    setToastMessage(null);

    try {
      const validClassroomUrl = isValidGoogleClassroomUrl(assignment.alternate_link);
      let openedPopupBlocked = false;
      if (validClassroomUrl && assignment.alternate_link) {
        const win = window.open(
          assignment.alternate_link,
          '_blank',
          'noopener,noreferrer',
        );
        if (win) {
          setSubmissionPageOpened(true);
        } else {
          openedPopupBlocked = true;
        }
      }

      if (selectedFormat === 'DOCX') {
        const blob = await generateDocxBlob(rescueDoc, templateId);
        const filename = sanitizeExportFilename(course?.name, assignment.title, 'docx');
        triggerBrowserDownload(blob, filename);
      } else if (selectedFormat === 'PDF') {
        const blob = generatePdfBlob(rescueDoc, templateId);
        const filename = sanitizeExportFilename(course?.name, assignment.title, 'pdf');
        triggerBrowserDownload(blob, filename);
      } else {
        const plainText = getPlainTextExport(rescueDoc);
        await navigator.clipboard.writeText(plainText);
      }

      const nowIso = new Date().toISOString();
      await backend
        .from('assignments')
        .update({
          last_exported_at: nowIso,
          last_export_format: selectedFormat,
        })
        .eq('id', assignment.id);

      setAssignment((prev) =>
        prev
          ? { ...prev, last_exported_at: nowIso, last_export_format: selectedFormat }
          : prev,
      );

      if (selectedFormat === 'TEXT') {
        setToastMessage(
          validClassroomUrl
            ? 'Draft copied to clipboard — paste or upload into Google Classroom to submit.'
            : 'Draft copied to clipboard.',
        );
      } else if (!validClassroomUrl) {
        setToastMessage(
          'File downloaded. Google Classroom link is unavailable for this assignment — upload it manually.',
        );
      } else if (openedPopupBlocked) {
        setToastMessage(
          'File downloaded. Your browser blocked the Classroom popup — use "Open Classroom" to submit.',
        );
      } else {
        setToastMessage(
          'File downloaded — drag & drop it into Google Classroom to submit.',
        );
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Document export failed.');
    } finally {
      setExporting(false);
    }
  }

  async function handleMarkSubmitted() {
    if (!assignment) return;
    setMarkingSubmitted(true);
    setErrorMessage(null);

    const { error } = await backend
      .from('assignments')
      .update({ system_state: 'SUBMITTED' })
      .eq('id', assignment.id);

    if (error) {
      setErrorMessage(`Failed to update submission status: ${error.message}`);
    } else {
      setAssignment((prev) => (prev ? { ...prev, system_state: 'SUBMITTED' } : prev));
      setToastMessage('Marked as submitted.');
    }
    setMarkingSubmitted(false);
  }

  const qualityReport = useMemo(() => {
    if (!rescueDoc) return null;
    return inspectRescueDocumentQuality(rescueDoc, {
      suppliedSourceUrls: sources
        .map((s) => s.url)
        .filter((u): u is string => Boolean(u)),
    });
  }, [rescueDoc, sources]);

  const activeTemplate = useMemo(() => getDocumentTemplate(templateId), [templateId]);

  const availableProviders = useMemo(() => {
    const set = new Set<AIProviderId>(['gemini']);
    for (const c of aiConnections) {
      if (c.status === 'active') set.add(c.provider);
    }
    return Array.from(set);
  }, [aiConnections]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] font-mono text-xs text-zinc-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#D4FF33]" strokeWidth={1.75} />
        LOADING_WORKSPACE...
      </div>
    );
  }

  if (!assignment) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#09090B] p-6 text-center text-[#FAFAFA]">
        <p className="text-sm text-rose-400">{errorMessage || 'Assignment not found.'}</p>
        <Link to="/dashboard" className="mt-4">
          <Button variant="secondary" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            Back to Dashboard
          </Button>
        </Link>
      </main>
    );
  }

  const isSubmitted = isAssignmentSubmitted(assignment);
  const hasClassroomLink = isValidGoogleClassroomUrl(assignment.alternate_link);
  const wordCount = qualityReport?.word_count ?? 0;
  const estPages = Math.max(1, Math.ceil(wordCount / 275));

  return (
    <div className="flex min-h-screen flex-col bg-[#09090B] text-[#FAFAFA]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090B]/95 px-4 py-3 backdrop-blur-xs sm:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/dashboard"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111114] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:text-[#FAFAFA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
              Dashboard
            </Link>
            <div className="min-w-0">
              <span className="block truncate font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                {course?.name ?? 'Course'}
                {course?.section ? ` · ${course.section}` : ''}
              </span>
              <h1 className="truncate text-sm font-semibold text-[#FAFAFA]">
                {assignment.title}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasClassroomLink && assignment.alternate_link && (
              <a
                href={assignment.alternate_link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setSubmissionPageOpened(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111114] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-[#18181B]"
              >
                Open Classroom
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              </a>
            )}

            <Button
              variant="secondary"
              size="sm"
              disabled={markingSubmitted || isSubmitted}
              onClick={() => void handleMarkSubmitted()}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.75} />
              {isSubmitted ? 'Submitted' : 'Mark Submitted'}
            </Button>
          </div>
        </div>
      </header>

      {/* Banners */}
      <div className="mx-auto w-full max-w-[1440px] space-y-2 px-4 pt-3 sm:px-6">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{errorMessage}</span>
          </div>
        )}
        {toastMessage && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
            <span className="flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {toastMessage}
            </span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-[11px] font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* 3-Column Dark Editorial Workspace */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-6 px-4 py-5 sm:px-6 lg:grid-cols-12">
        {/* LEFT SIDEBAR: Brief, Outline, Sources */}
        <aside className="space-y-4 lg:col-span-3">
          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <div className="flex items-center justify-between">
              <LiveCountdown dueAt={assignment.due_at} isSubmitted={isSubmitted} />
              {assignment.max_points !== null && (
                <Badge tone="neutral" className="font-mono-num">
                  {assignment.max_points} pts
                </Badge>
              )}
            </div>
            <div>
              <h2 className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
                Assignment Brief
              </h2>
              <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-zinc-400">
                {assignment.description?.trim() || 'No detailed instructions provided.'}
              </p>
            </div>
          </div>

          {rescueDoc && (
            <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-4">
              <h2 className="mb-2.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <ListTree className="h-3.5 w-3.5 text-[#D4FF33]" strokeWidth={1.75} />
                Outline
              </h2>
              <ul className="space-y-1">
                {rescueDoc.sections.map((sec, idx) => (
                  <li key={sec.id}>
                    <button
                      type="button"
                      onClick={() => setActiveSectionId(sec.id)}
                      className={`w-full truncate rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                        activeSectionId === sec.id
                          ? 'bg-[#D4FF33]/10 font-medium text-[#D4FF33]'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-[#FAFAFA]'
                      }`}
                    >
                      {activeTemplate.headingNumbering && sec.level === 1
                        ? `${idx + 1}. ${sec.heading}`
                        : sec.heading}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <BookOpen className="h-3.5 w-3.5 text-violet-400" strokeWidth={1.75} />
                Sources
              </h2>
              <button
                type="button"
                onClick={() => setShowAddSource((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D4FF33] hover:underline"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                Add
              </button>
            </div>

            {showAddSource && (
              <form
                onSubmit={handleAddSource}
                className="mb-3 space-y-2 rounded-lg border border-white/[0.08] bg-[#18181B] p-3"
              >
                <input
                  type="text"
                  required
                  placeholder="Source title"
                  value={sourceTitle}
                  onChange={(e) => setSourceTitle(e.target.value)}
                  className="w-full rounded border border-white/[0.12] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA]"
                />
                <input
                  type="url"
                  placeholder="https://... (optional)"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  className="w-full rounded border border-white/[0.12] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA]"
                />
                <textarea
                  rows={2}
                  placeholder="Key evidence / quote (optional)"
                  value={sourceEvidence}
                  onChange={(e) => setSourceEvidence(e.target.value)}
                  className="w-full rounded border border-white/[0.12] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA]"
                />
                <Button type="submit" size="sm" disabled={addingSource} className="w-full">
                  Save Source
                </Button>
              </form>
            )}

            {sources.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-zinc-500">
                No sources attached. Add verified URLs or notes before regenerating so AI
                cites real sources.
              </p>
            ) : (
              <ul className="space-y-2">
                {sources.map((src) => (
                  <li
                    key={src.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#18181B] p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#FAFAFA]">
                        {src.title}
                      </p>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {src.verification_status}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSource(src.id)}
                      aria-label={`Remove ${src.title}`}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* CENTER AREA: Document Focus */}
        <section className="flex flex-col gap-4 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#111114] p-3">
            <div className="flex items-center gap-2">
              <Button
                variant={editMode ? 'primary' : 'secondary'}
                size="sm"
                disabled={!rescueDoc}
                onClick={() => setEditMode((prev) => !prev)}
              >
                {editMode ? (
                  <>
                    <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Preview
                  </>
                ) : (
                  <>
                    <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Edit Mode
                  </>
                )}
              </Button>

              <select
                aria-label="Document template"
                value={templateId}
                onChange={(e) => {
                  const nextId = e.target.value as DocumentTemplateId;
                  setTemplateId(nextId);
                  if (rescueDoc) scheduleSave(rescueDoc, nextId);
                }}
                className="rounded-lg border border-white/[0.12] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
              >
                {Object.values(DOCUMENT_TEMPLATES).map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3">
              {saveState === 'saving' && (
                <span className="font-mono-num text-[11px] text-zinc-500">Saving...</span>
              )}
              {saveState === 'saved' && (
                <span className="font-mono-num text-[11px] text-emerald-400">Saved</span>
              )}
              {rescueDoc && (
                <span className="font-mono-num text-[11px] text-zinc-400">
                  {wordCount} words · ~{estPages}p
                </span>
              )}
            </div>
          </div>

          {!rescueDoc ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-[#111114] p-12 text-center">
              <Sparkles className="mb-3 h-7 w-7 text-violet-400" strokeWidth={1.75} />
              <p className="text-sm font-semibold text-[#FAFAFA]">No draft generated yet</p>
              <p className="mt-1 max-w-sm text-xs text-zinc-400">
                Choose your AI provider on the right and generate a structured academic
                document ready for DOCX or PDF export.
              </p>
              <Button
                size="md"
                disabled={generating}
                onClick={() => void handleGenerateOrRegenerate()}
                className="mt-5"
              >
                {generating && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
                {generating ? 'Running pipeline...' : 'Generate Draft'}
              </Button>
            </div>
          ) : editMode ? (
            <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#111114] p-5">
              <input
                type="text"
                aria-label="Document title"
                value={rescueDoc.title}
                onChange={(e) => scheduleSave({ ...rescueDoc, title: e.target.value })}
                className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-sm font-semibold text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
              />
              {rescueDoc.sections.map((section, sIdx) => (
                <div
                  key={section.id}
                  className="space-y-2.5 rounded-lg border border-white/[0.08] bg-[#18181B] p-4"
                >
                  <input
                    type="text"
                    value={section.heading}
                    onChange={(e) => updateSectionHeading(sIdx, e.target.value)}
                    className="w-full rounded border border-white/[0.12] bg-[#09090B] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA]"
                  />
                  {section.blocks.map((block, bIdx) => {
                    if (block.type === 'paragraph') {
                      return (
                        <textarea
                          key={bIdx}
                          rows={4}
                          value={block.content}
                          onChange={(e) =>
                            updateBlock(sIdx, bIdx, {
                              type: 'paragraph',
                              content: e.target.value,
                            })
                          }
                          className="w-full rounded border border-white/[0.12] bg-[#09090B] p-2.5 text-xs leading-relaxed text-zinc-200"
                        />
                      );
                    }
                    if (block.type === 'bullet_list' || block.type === 'numbered_list') {
                      return (
                        <textarea
                          key={bIdx}
                          rows={Math.max(3, block.items.length)}
                          value={block.items.join('\n')}
                          onChange={(e) =>
                            updateBlock(sIdx, bIdx, {
                              type: block.type,
                              items: e.target.value.split('\n'),
                            })
                          }
                          className="w-full rounded border border-white/[0.12] bg-[#09090B] p-2.5 text-xs text-zinc-200"
                        />
                      );
                    }
                    if (block.type === 'code') {
                      return (
                        <textarea
                          key={bIdx}
                          rows={4}
                          value={block.content}
                          onChange={(e) =>
                            updateBlock(sIdx, bIdx, {
                              type: 'code',
                              language: block.language,
                              content: e.target.value,
                            })
                          }
                          className="font-mono-num w-full rounded border border-white/[0.12] bg-[#09090B] p-2.5 text-xs text-[#D4FF33]"
                        />
                      );
                    }
                    return null;
                  })}
                </div>
              ))}
            </div>
          ) : (
            <article
              style={{
                fontFamily: activeTemplate.fontFamily,
                lineHeight: activeTemplate.lineSpacing,
              }}
              className="rounded-xl border border-white/[0.08] bg-white p-6 text-zinc-900 shadow-lg sm:p-10"
            >
              <header className="border-b border-zinc-200 pb-5">
                <h2 className="text-2xl font-bold tracking-tight text-zinc-900">
                  {rescueDoc.title}
                </h2>
                {rescueDoc.subtitle && (
                  <p className="mt-1 text-sm italic text-zinc-600">{rescueDoc.subtitle}</p>
                )}
                {rescueDoc.studentHeader && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                    {rescueDoc.studentHeader.studentName && (
                      <span>Student: {rescueDoc.studentHeader.studentName}</span>
                    )}
                    {rescueDoc.studentHeader.courseName && (
                      <span>Course: {rescueDoc.studentHeader.courseName}</span>
                    )}
                    {rescueDoc.studentHeader.submissionDate && (
                      <span>Date: {rescueDoc.studentHeader.submissionDate}</span>
                    )}
                  </div>
                )}
              </header>

              <div className="mt-6 space-y-6">
                {rescueDoc.sections.map((section, idx) => {
                  const headingLabel =
                    activeTemplate.headingNumbering && section.level === 1
                      ? `${idx + 1}. ${section.heading}`
                      : section.heading;
                  return (
                    <section key={section.id} className="space-y-3">
                      <h3 className="text-lg font-bold text-zinc-900">{headingLabel}</h3>
                      {section.blocks.map((block, bIdx) => {
                        if (block.type === 'paragraph') {
                          return (
                            <p key={bIdx} className="text-sm text-zinc-800">
                              {block.content}
                            </p>
                          );
                        }
                        if (block.type === 'bullet_list') {
                          return (
                            <ul key={bIdx} className="list-disc space-y-1 pl-5 text-sm text-zinc-800">
                              {block.items.map((item, i) => (
                                <li key={i}>{item}</li>
                              ))}
                            </ul>
                          );
                        }
                        if (block.type === 'numbered_list') {
                          return (
                            <ol key={bIdx} className="list-decimal space-y-1 pl-5 text-sm text-zinc-800">
                              {block.items.map((item, i) => (
                                <li key={i}>{item}</li>
                              ))}
                            </ol>
                          );
                        }
                        if (block.type === 'code') {
                          return (
                            <pre
                              key={bIdx}
                              className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-4 font-mono text-xs text-zinc-900"
                            >
                              <code>{block.content}</code>
                            </pre>
                          );
                        }
                        if (block.type === 'table') {
                          return (
                            <div key={bIdx} className="overflow-x-auto">
                              <table className="w-full border-collapse border border-zinc-300 text-left text-xs">
                                {block.headers.length > 0 && (
                                  <thead className="bg-zinc-100">
                                    <tr>
                                      {block.headers.map((h, i) => (
                                        <th key={i} className="border border-zinc-300 px-3 py-2 font-semibold">
                                          {h}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                )}
                                <tbody>
                                  {block.rows.map((row, rIdx) => (
                                    <tr key={rIdx}>
                                      {row.map((cell, cIdx) => (
                                        <td key={cIdx} className="border border-zinc-300 px-3 py-2">
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          );
                        }
                        return null;
                      })}
                    </section>
                  );
                })}

                {rescueDoc.references.length > 0 && (
                  <section className="border-t border-zinc-200 pt-5">
                    <h3 className="mb-3 text-base font-bold text-zinc-900">References</h3>
                    <ol className="list-decimal space-y-1.5 pl-5 text-xs text-zinc-700">
                      {rescueDoc.references.map((ref, idx) => (
                        <li key={idx}>
                          {[
                            ref.authors?.join(', '),
                            ref.year ? `(${ref.year})` : undefined,
                            ref.title,
                            ref.publication,
                            ref.url,
                          ]
                            .filter(Boolean)
                            .join('. ')}
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
              </div>
            </article>
          )}
        </section>

        {/* RIGHT SIDEBAR: AI Controls, Quality & Export */}
        <aside className="space-y-4 lg:col-span-3">
          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <Cpu className="h-3.5 w-3.5 text-[#D4FF33]" strokeWidth={1.75} />
                AI Provider
              </h2>
              <Link to="/settings" className="text-[11px] font-medium text-[#D4FF33] hover:underline">
                Configure
              </Link>
            </div>

            <div className="space-y-2">
              <select
                aria-label="Select AI provider"
                value={selectedProvider}
                onChange={(e) => {
                  const nextProv = e.target.value as AIProviderId;
                  setSelectedProvider(nextProv);
                  const conn = aiConnections.find((c) => c.provider === nextProv);
                  const models = listModelsForProvider(nextProv);
                  setSelectedModel(conn?.selected_model || models[0]?.id || '');
                }}
                className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA]"
              >
                {availableProviders.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov === 'gemini'
                      ? 'Google Gemini'
                      : prov === 'anthropic'
                        ? 'Anthropic Claude'
                        : 'OpenAI'}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select AI model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA]"
              >
                {listModelsForProvider(selectedProvider).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            <Button
              variant="secondary"
              size="sm"
              disabled={generating}
              onClick={() => void handleGenerateOrRegenerate()}
              className="w-full"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {rescueDoc ? 'Regenerate Full Document' : 'Generate Full Document'}
            </Button>
          </div>

          {rescueDoc && activeSectionId && (
            <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#111114] p-4">
              <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <Wand2 className="h-3.5 w-3.5 text-violet-400" strokeWidth={1.75} />
                Refine Section
              </h2>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['regenerate_section', 'Regenerate'],
                    ['expand', 'Expand'],
                    ['simplify', 'Simplify'],
                    ['improve_transitions', 'Transitions'],
                    ['add_examples', 'Add Examples'],
                    ['improve_paragraph', 'Polish Prose'],
                  ] as const
                ).map(([actionKey, label]) => (
                  <button
                    key={actionKey}
                    type="button"
                    disabled={refiningAction !== null}
                    onClick={() => void handleRefineSection(actionKey)}
                    className="rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-[#222226] hover:text-[#FAFAFA] disabled:opacity-50"
                  >
                    {refiningAction === actionKey ? 'Working...' : label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {qualityReport && (
            <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#111114] p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" strokeWidth={1.75} />
                  Quality &amp; Citations
                </h2>
                <Badge tone={qualityReport.overall_status === 'passed' ? 'success' : 'warning'}>
                  {qualityReport.overall_status === 'passed' ? 'Ready' : 'Needs Review'}
                </Badge>
              </div>

              <div className="space-y-1 text-[11px] text-zinc-400">
                <div className="flex justify-between">
                  <span>Citation status</span>
                  <span className="font-mono-num text-[#FAFAFA]">
                    {qualityReport.citation_status}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Requirements covered</span>
                  <span className="font-mono-num text-[#FAFAFA]">
                    {qualityReport.requirements_covered}/{qualityReport.requirements_total}
                  </span>
                </div>
              </div>

              {qualityReport.issues.length > 0 && (
                <ul className="space-y-1.5 border-t border-white/[0.08] pt-2 text-[11px] text-amber-300">
                  {qualityReport.issues.slice(0, 4).map((issue, idx) => (
                    <li key={idx}>• {issue.description}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Export Format Pills & 1-Click Submit Flow */}
          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <h2 className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Export &amp; Submit
            </h2>

            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Export format">
              {(
                [
                  ['DOCX', 'Word .DOCX'],
                  ['PDF', 'PDF .PDF'],
                  ['TEXT', 'Copy Text'],
                ] as const
              ).map(([fmt, label]) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSelectedFormat(fmt)}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    selectedFormat === fmt
                      ? 'border-[#D4FF33]/50 bg-[#D4FF33]/10 text-[#D4FF33]'
                      : 'border-white/[0.08] bg-[#18181B] text-zinc-400 hover:text-[#FAFAFA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <Button
              variant="primary"
              size="md"
              disabled={exporting || !rescueDoc}
              onClick={() => void handleDownloadAndOpenClassroom()}
              className="w-full"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              Download &amp; Open Classroom Submission
            </Button>

            <div className="space-y-1 border-t border-white/[0.08] pt-2.5 text-[10px] text-zinc-500">
              <p className="font-mono-num">
                {assignment.last_exported_at
                  ? `Last exported (${assignment.last_export_format}): ${new Date(assignment.last_exported_at).toLocaleTimeString()}`
                  : 'Not exported yet.'}
              </p>
              {submissionPageOpened && (
                <p className="font-medium text-emerald-400">Classroom submission tab opened.</p>
              )}
              <p>Review, verify sources, and submit manually on Google Classroom.</p>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
