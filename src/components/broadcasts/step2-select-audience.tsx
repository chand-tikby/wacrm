'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  countAudience,
  NO_FOLLOW_UP_STAGE_ID,
  type AudienceConfig,
  type AudienceType,
  type CustomFieldFilter,
  type CustomFieldOperator,
} from '@/lib/broadcast-audience';
import { parseBroadcastCsv } from '@/lib/broadcast-csv';
import { CustomField, Pipeline, PipelineStage, Tag } from '@/types';
import { Button } from '@/components/ui/button';
import { PhoneCountrySelect } from '@/components/contacts/phone-country-select';
import { toast } from 'sonner';
import {
  Users,
  Tags,
  Filter,
  GitBranch,
  Upload,
  FileText,
  Loader2,
  ArrowRight,
  ArrowLeft,
  X,
  Globe,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

interface Step2Props {
  audience: AudienceConfig;
  onUpdate: (audience: AudienceConfig) => void;
  onNext: () => void;
  onBack: () => void;
}

export function Step2SelectAudience({
  audience,
  onUpdate,
  onNext,
  onBack,
}: Step2Props) {
  const t = useTranslations('Broadcasts.wizard');

  const OPERATOR_OPTIONS = useMemo<{ value: CustomFieldOperator; label: string }[]>(() => [
    { value: 'is', label: t('selectAudience.operatorIs') },
    { value: 'is_not', label: t('selectAudience.operatorIsNot') },
    { value: 'contains', label: t('selectAudience.operatorContains') },
  ], [t]);

  const audienceOptions = useMemo<{
    type: AudienceType;
    label: string;
    description: string;
    icon: typeof Users;
  }[]>(() => [
    {
      type: 'all',
      label: t('selectAudience.method.all'),
      description: t('selectAudience.allDescLoading'),
      icon: Users,
    },
    {
      type: 'tags',
      label: t('selectAudience.method.tags'),
      description: t('selectAudience.tagDesc'),
      icon: Tags,
    },
    {
      type: 'stage',
      label: 'Filter by Follow up',
      description: 'Send to contacts in specific pipeline stages.',
      icon: GitBranch,
    },
    {
      type: 'custom_field',
      label: t('selectAudience.method.customField'),
      description: t('selectAudience.customFieldDesc'),
      icon: Filter,
    },
    {
      type: 'csv',
      label: t('selectAudience.method.csv'),
      description: t('selectAudience.csvDesc'),
      icon: Upload,
    },
  ], [t]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('all');
  const [stageSearch, setStageSearch] = useState('');
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [loadingStages, setLoadingStages] = useState(false);
  const [loadingFields, setLoadingFields] = useState(false);
  const [estimatedCount, setEstimatedCount] = useState<number | null>(null);
  const [loadingCount, setLoadingCount] = useState(false);
  // The picked file's name, shown back to the user. The parsed rows
  // themselves live on `audience.csvContacts` (owned by the wizard) so
  // they survive stepping forward and back.
  const [pickedCsvName, setPickedCsvName] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const csvCount = audience.csvContacts?.length ?? 0;
  // Only meaningful while the rows it produced are still in play —
  // picking another audience type wipes `csvContacts`.
  const csvFileName = csvCount > 0 ? pickedCsvName : null;

  // Tags are used both by the primary "Filter by Tags" audience type
  // AND by the exclude-list below — so always load once on mount.
  useEffect(() => {
    async function fetchTags() {
      setLoadingTags(true);
      try {
        const supabase = createClient();
        const { data } = await supabase.from('tags').select('*').order('name');
        setTags(data ?? []);
      } finally {
        setLoadingTags(false);
      }
    }
    fetchTags();
  }, []);

  // Lazy-load custom fields only when that audience type is active.
  useEffect(() => {
    if (audience.type !== 'custom_field') return;
    async function fetchFields() {
      setLoadingFields(true);
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from('custom_fields')
          .select('*')
          .order('field_name');
        setCustomFields(data ?? []);
      } finally {
        setLoadingFields(false);
      }
    }
    fetchFields();
  }, [audience.type]);

  useEffect(() => {
    if (audience.type !== 'stage' && audience.type !== 'custom_field') return;
    async function fetchPipelinesAndStages() {
      setLoadingStages(true);
      try {
        const supabase = createClient();
        const [pRes, sRes] = await Promise.all([
          supabase.from('pipelines').select('*').order('created_at'),
          supabase.from('pipeline_stages').select('*').order('position'),
        ]);
        setPipelines(pRes.data ?? []);
        const loadedStages = (sRes.data ?? []) as PipelineStage[];
        setStages(loadedStages);
        if (
          audience.type === 'stage' &&
          audience.stageIds &&
          audience.stageIds.length > 0 &&
          selectedPipelineId === 'all'
        ) {
          const match = loadedStages.find((s) =>
            audience.stageIds!.includes(s.id),
          );
          if (match) setSelectedPipelineId(match.pipeline_id);
        }
      } finally {
        setLoadingStages(false);
      }
    }
    fetchPipelinesAndStages();
  }, [audience.type]);

  const estimateSeq = useRef(0);
  const fetchEstimatedCount = useCallback(async () => {
    const seq = ++estimateSeq.current;
    setLoadingCount(true);
    let count: number | null;
    try {
      count = await countAudience(createClient(), {
        type: audience.type,
        tagIds: audience.tagIds,
        stageIds: audience.stageIds,
        customField: audience.customField,
        csvContacts: audience.csvContacts,
        excludeTagIds: audience.excludeTagIds,
        countryCode: audience.countryCode,
      });
    } catch {
      count = null;
    }
    if (seq !== estimateSeq.current) return;
    setEstimatedCount(count);
    setLoadingCount(false);
  }, [
    audience.type,
    audience.tagIds,
    audience.stageIds,
    audience.customField,
    audience.csvContacts,
    audience.excludeTagIds,
    audience.countryCode,
  ]);

  useEffect(() => {
    fetchEstimatedCount();
  }, [fetchEstimatedCount]);

  async function handleCsvChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const result = parseBroadcastCsv(await selected.text());

    if (!result.ok) {
      toast.error(
        result.error === 'missing_phone_column'
          ? t('selectAudience.errorCsvMissingPhone')
          : t('selectAudience.errorCsvParse'),
      );
      // Clear the input so re-picking the same corrected file still
      // fires `change` (the browser suppresses it for an identical value).
      e.target.value = '';
      setPickedCsvName(null);
      onUpdate({ ...audience, csvContacts: undefined });
      return;
    }

    // Rows without a leading `+` and country code were refused (issue
    // #586). Say so, or a spreadsheet export that stripped the `+` looks
    // like a mysteriously smaller audience.
    if (result.invalid > 0) {
      toast.warning(
        t('selectAudience.csvInvalidPhones', { count: result.invalid }),
      );
    }

    setPickedCsvName(selected.name);
    onUpdate({ ...audience, csvContacts: result.contacts });
  }

  function toggleTag(tagId: string) {
    const current = audience.tagIds ?? [];
    const updated = current.includes(tagId)
      ? current.filter((id) => id !== tagId)
      : [...current, tagId];
    onUpdate({ ...audience, tagIds: updated });
  }

  function toggleStage(stageId: string) {
    const current = audience.stageIds ?? [];
    const updated = current.includes(stageId)
      ? current.filter((id) => id !== stageId)
      : [...current, stageId];
    onUpdate({ ...audience, stageIds: updated });
  }

  function toggleExcludeTag(tagId: string) {
    const current = audience.excludeTagIds ?? [];
    const updated = current.includes(tagId)
      ? current.filter((id) => id !== tagId)
      : [...current, tagId];
    onUpdate({ ...audience, excludeTagIds: updated });
  }

  function updateCustomField(patch: Partial<CustomFieldFilter>) {
    const prev = audience.customField ?? {
      fieldId: '',
      operator: 'is' as CustomFieldOperator,
      value: '',
    };
    onUpdate({ ...audience, customField: { ...prev, ...patch } });
  }

  const isValid =
    audience.type === 'all' ||
    (audience.type === 'tags' && audience.tagIds && audience.tagIds.length > 0) ||
    (audience.type === 'stage' &&
      audience.stageIds &&
      audience.stageIds.length > 0) ||
    (audience.type === 'custom_field' &&
      !!audience.customField?.fieldId &&
      audience.customField.value.length > 0) ||
    (audience.type === 'csv' &&
      audience.csvContacts &&
      audience.csvContacts.length > 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('selectAudience.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('selectAudience.subtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {audienceOptions.map((option: { type: AudienceType; label: string; description: string; icon: typeof Users }) => {
          const isSelected = audience.type === option.type;
          const Icon = option.icon;
          return (
            <button
              key={option.type}
              onClick={() =>
                onUpdate({
                  ...audience,
                  type: option.type,
                  // Wipe shape fields from other types to avoid stale
                  // config leaking across selections.
                  tagIds: option.type === 'tags' ? audience.tagIds : undefined,
                  stageIds:
                    option.type === 'stage' ? audience.stageIds : undefined,
                  customField:
                    option.type === 'custom_field'
                      ? audience.customField
                      : undefined,
                  csvContacts:
                    option.type === 'csv' ? audience.csvContacts : undefined,
                })
              }
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                isSelected
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                  : 'border-border bg-card/50 hover:border-border'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  isSelected
                    ? 'bg-primary/10 text-primary'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">{option.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {option.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {audience.type === 'tags' && (
        <div className="rounded-xl border border-border bg-card/50 p-4">
          <p className="mb-3 text-sm font-medium text-foreground">{t('selectAudience.selectTags')}</p>
          {loadingTags ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : tags.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('selectAudience.noTagsFound')}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => {
                const isSelected = audience.tagIds?.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    onClick={() => toggleTag(tag.id)}
                    className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                      isSelected
                        ? 'border-primary/30 bg-primary/10 text-primary'
                        : 'border-border bg-muted text-muted-foreground hover:border-border'
                    }`}
                  >
                    <span
                      className="mr-1.5 h-2 w-2 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    {tag.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {audience.type === 'stage' && (
        <div className="space-y-4 rounded-xl border border-border bg-card/50 p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-foreground">
              Select Follow up stages
            </p>
            {pipelines.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by pipeline"
                  value={selectedPipelineId}
                  onChange={(e) => setSelectedPipelineId(e.target.value)}
                  className="h-8 rounded-lg border border-border bg-muted px-2.5 text-xs text-foreground outline-none focus:border-primary"
                >
                  <option value="all">All pipelines ({pipelines.length})</option>
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={stageSearch}
                  onChange={(e) => setStageSearch(e.target.value)}
                  placeholder="Search stages…"
                  className="h-8 w-40 rounded-lg border border-border bg-muted px-2.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                />
              </div>
            )}
          </div>
          {loadingStages ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : (
            <div className="max-h-52 space-y-3 overflow-y-auto pr-1">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => toggleStage(NO_FOLLOW_UP_STAGE_ID)}
                  className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                    audience.stageIds?.includes(NO_FOLLOW_UP_STAGE_ID)
                      ? 'border-primary/40 bg-primary/15 text-primary'
                      : 'border-border bg-muted text-muted-foreground hover:border-border'
                  }`}
                >
                  <span className="mr-1.5 h-2 w-2 rounded-full bg-zinc-400" />
                  No Follow up (Not in any pipeline)
                </button>
              </div>
              {stages.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No pipeline stages found.
                </p>
              ) : (
                pipelines
                  .filter(
                    (p) =>
                      selectedPipelineId === 'all' || p.id === selectedPipelineId,
                  )
                  .map((p) => {
                    const q = stageSearch.trim().toLowerCase();
                    const pStages = stages.filter(
                      (s) =>
                        s.pipeline_id === p.id &&
                        (!q || s.name.toLowerCase().includes(q)),
                    );
                    if (pStages.length === 0) return null;
                    return (
                      <div key={p.id} className="space-y-1.5">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          {p.name}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {pStages.map((stage) => {
                            const isSelected = audience.stageIds?.includes(stage.id);
                            return (
                              <button
                                key={stage.id}
                                type="button"
                                onClick={() => toggleStage(stage.id)}
                                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                                  isSelected
                                    ? 'border-primary/30 bg-primary/10 text-primary'
                                    : 'border-border bg-muted text-muted-foreground hover:border-border'
                                }`}
                              >
                                <span
                                  className="mr-1.5 h-2 w-2 rounded-full"
                                  style={{ backgroundColor: stage.color }}
                                />
                                {stage.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          )}
        </div>
      )}

      {audience.type === 'custom_field' && (
        <div className="space-y-3 rounded-xl border border-border bg-card/50 p-4">
          <p className="text-sm font-medium text-foreground">{t('selectAudience.method.customField')}</p>
          {loadingFields ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : customFields.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('selectAudience.errorLoadFields')}
            </p>
          ) : (() => {
            const selectedField = customFields.find(
              (f) => f.id === audience.customField?.fieldId,
            );
            const isFollowUpField =
              selectedField?.field_name.trim().toLowerCase() === 'follow up' &&
              stages.length > 0;
            const visiblePipelines =
              selectedPipelineId === 'all'
                ? pipelines
                : pipelines.filter((p) => p.id === selectedPipelineId);

            return (
            <div
              className={`grid grid-cols-1 gap-2 ${
                isFollowUpField && pipelines.length > 1
                  ? 'sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_105px_minmax(0,1fr)_minmax(0,1fr)]'
                  : 'sm:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]'
              }`}
            >
              <select
                value={audience.customField?.fieldId ?? ''}
                onChange={(e) => updateCustomField({ fieldId: e.target.value })}
                className="h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              >
                <option value="">{t('selectAudience.selectField')}</option>
                {customFields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.field_name}
                  </option>
                ))}
              </select>
              <select
                value={audience.customField?.operator ?? 'is'}
                onChange={(e) =>
                  updateCustomField({
                    operator: e.target.value as CustomFieldOperator,
                  })
                }
                className="h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              >
                {OPERATOR_OPTIONS.map((op: { value: CustomFieldOperator; label: string }) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
              {isFollowUpField ? (
                <>
                  {pipelines.length > 1 && (
                    <select
                      aria-label="Pipeline"
                      value={selectedPipelineId}
                      onChange={(e) => setSelectedPipelineId(e.target.value)}
                      className="h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    >
                      <option value="all">All pipelines</option>
                      {pipelines.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={audience.customField?.value ?? ''}
                    onChange={(e) =>
                      updateCustomField({ value: e.target.value })
                    }
                    className="h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  >
                    <option value="">Select stage…</option>
                    {visiblePipelines.map((p) => {
                      const pStages = stages.filter(
                        (s) => s.pipeline_id === p.id,
                      );
                      if (pStages.length === 0) return null;
                      return (
                        <optgroup key={p.id} label={p.name}>
                          {pStages.map((s) => (
                            <option key={s.id} value={s.name}>
                              {s.name}
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </>
              ) : (
                <input
                  type="text"
                  value={audience.customField?.value ?? ''}
                  onChange={(e) =>
                    updateCustomField({ value: e.target.value })
                  }
                  placeholder={t('selectAudience.valuePlaceholder')}
                  className="h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                />
              )}
            </div>
            );
          })()}
        </div>
      )}

      {audience.type === 'csv' && (
        <div className="space-y-3 rounded-xl border border-border bg-card/50 p-4">
          <div>
            <p className="text-sm font-medium text-foreground">
              {t('selectAudience.uploadCsv')}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t('selectAudience.csvFormatDesc')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="group flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center transition-colors hover:border-primary/40 hover:bg-muted/70"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:text-foreground">
              {csvFileName ? (
                <FileText className="h-5 w-5" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <p className="text-sm text-foreground">
              {csvFileName ?? t('selectAudience.uploadCsv')}
            </p>
            {csvCount > 0 && (
              <p className="text-xs text-primary">
                {t('selectAudience.csvContactsFound', { count: csvCount })}
              </p>
            )}
          </button>

          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvChange}
            className="hidden"
          />
        </div>
      )}

      <div className="rounded-xl border border-border bg-card/50 p-4">
        <div className="mb-1 flex items-center gap-2">
          <Globe className="h-4 w-4 text-primary" />
          <p className="text-sm font-medium text-foreground">
            {t('selectAudience.countryTitle')}
          </p>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          {t('selectAudience.countryDesc')}
        </p>
        <PhoneCountrySelect
          value={audience.countryCode ?? null}
          onChange={(next) =>
            onUpdate({ ...audience, countryCode: next ?? undefined })
          }
          className="w-full bg-muted sm:w-72"
        />
      </div>

      {/* Exclude list — applies regardless of audience type */}
      <div className="rounded-xl border border-border bg-card/50 p-4">
        <div className="mb-3 flex items-center gap-2">
          <X className="h-4 w-4 text-red-400" />
          <p className="text-sm font-medium text-foreground">
            {t('selectAudience.excludeTags')}
          </p>
        </div>
        {tags.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('selectAudience.noTagsFound')}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => {
              const isExcluded = audience.excludeTagIds?.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  onClick={() => toggleExcludeTag(tag.id)}
                  className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                    isExcluded
                      ? 'border-red-500/30 bg-red-500/10 text-red-300'
                      : 'border-border bg-muted text-muted-foreground hover:border-border'
                  }`}
                >
                  <span
                    className="mr-1.5 h-2 w-2 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Audience Summary */}
      <div className="rounded-xl border border-border bg-card/50 p-4">
        <p className="mb-2 text-sm font-medium text-foreground">{t('selectAudience.audienceSummary')}</p>
        {loadingCount ? (
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span className="text-xs text-muted-foreground">{t('selectAudience.calculating')}</span>
          </div>
        ) : estimatedCount !== null ? (
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <span className="text-sm text-foreground">
              {estimatedCount.toLocaleString()}
            </span>
            <span className="text-xs text-muted-foreground">{t('selectAudience.estimatedRecipients')}</span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('selectAudience.selectTypeForEstimate')}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border pt-4">
        <Button
          variant="outline"
          onClick={onBack}
          className="border-border text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('back')}
        </Button>
        <Button
          onClick={onNext}
          disabled={!isValid}
          className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {t('next')}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
