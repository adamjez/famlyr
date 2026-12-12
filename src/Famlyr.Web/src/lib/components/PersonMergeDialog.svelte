<script lang="ts">
    import type { PersonDetailModel, PersonModel, PersonRelationshipsResponse, PersonSearchResultModel } from '$lib/types/api';
    import { getPerson, getRelationships, mergePersons } from '$lib/api/persons';
    import PersonSearch from './PersonSearch.svelte';
    import { showToast } from '$lib/stores/toast.svelte';
    import { t } from '$lib/i18n.svelte';

    type FieldKey = 'firstName' | 'lastName' | 'birthName' | 'gender' | 'birthDate' | 'deathDate';
    type ValueSource = 'current' | 'duplicate';
    type NotesMode = ValueSource | 'combine';

    interface Props {
        person: PersonModel;
        treeId: string;
        onCancel: () => void;
        onMerged: (personId: string) => void;
    }

    let { person, treeId, onCancel, onMerged }: Props = $props();

    const mergeFields = [
        { key: 'firstName', label: 'firstName' },
        { key: 'lastName', label: 'lastName' },
        { key: 'birthName', label: 'birthName' },
        { key: 'gender', label: 'gender' },
        { key: 'birthDate', label: 'birthDate' },
        { key: 'deathDate', label: 'deathDate' }
    ] as const;

    let currentPerson = $state<PersonDetailModel | null>(null);
    let duplicatePerson = $state<PersonDetailModel | null>(null);
    let currentRelationships = $state<PersonRelationshipsResponse | null>(null);
    let duplicateRelationships = $state<PersonRelationshipsResponse | null>(null);
    let keepPersonId = $state('');
    let fieldSources = $state<Record<FieldKey, ValueSource>>({
        firstName: 'current',
        lastName: 'current',
        birthName: 'current',
        gender: 'current',
        birthDate: 'current',
        deathDate: 'current'
    });
    let notesMode = $state<NotesMode>('current');
    let isLoading = $state(true);
    let isSubmitting = $state(false);
    let showConfirmation = $state(false);

    $effect(() => {
        void loadCurrentPerson();
    });

    async function loadCurrentPerson() {
        try {
            const [details, relationships] = await Promise.all([
                getPerson(treeId, person.id),
                getRelationships(treeId, person.id)
            ]);
            currentPerson = details;
            currentRelationships = relationships;
            keepPersonId = person.id;
        } catch (error) {
            showToast(error instanceof Error ? error.message : t('failedToLoadPersonForMerge'), 'error');
            onCancel();
        } finally {
            isLoading = false;
        }
    }

    function formatName(value: { firstName: string | null; lastName: string | null }): string {
        if (!value.firstName && !value.lastName) return t('unknownPerson');
        return [value.firstName, value.lastName].filter(Boolean).join(' ');
    }

    function shortId(id: string): string {
        return id.slice(-8);
    }

    function initials(value: { firstName: string | null; lastName: string | null }): string {
        return `${value.firstName?.[0] ?? ''}${value.lastName?.[0] ?? ''}`.toUpperCase() || '?';
    }

    function recordLabel(source: ValueSource): string {
        const value = sourcePerson(source);
        const label = source === 'current' ? t('currentPerson') : t('matchedPerson');
        return `${label} (${shortId(value.id)})`;
    }

    function summarizePeople(people: { firstName: string | null; lastName: string | null }[]): string {
        if (people.length === 0) return t('noRelationshipsRecorded');
        const names = people.slice(0, 3).map(formatName);
        if (people.length > 3) names.push(`+${people.length - 3}`);
        return names.join(', ');
    }

    function formatFieldValue(value: string | null): string {
        if (!value) return t('unknown');
        if (value === 'Unknown') return t('unknownGender');
        if (value === 'Male') return t('male');
        if (value === 'Female') return t('female');
        if (value === 'Other') return t('other');
        return value;
    }

    function valueFor(value: PersonDetailModel, key: FieldKey): string | null {
        return value[key];
    }

    function defaultSource(currentValue: string | null, duplicateValue: string | null, key: FieldKey): ValueSource {
        if (key === 'gender' && currentValue === 'Unknown' && duplicateValue !== 'Unknown') return 'duplicate';
        return !currentValue && duplicateValue ? 'duplicate' : 'current';
    }

    async function handleSelectDuplicate(result: PersonSearchResultModel) {
        isLoading = true;
        try {
            const [details, relationships] = await Promise.all([
                getPerson(treeId, result.id),
                getRelationships(treeId, result.id)
            ]);
            duplicatePerson = details;
            duplicateRelationships = relationships;
            if (!currentPerson) return;
            keepPersonId = person.id;
            for (const field of mergeFields) {
                fieldSources[field.key] = defaultSource(
                    valueFor(currentPerson, field.key),
                    valueFor(duplicatePerson, field.key),
                    field.key
                );
            }
            if (
                currentPerson.notes &&
                duplicatePerson.notes &&
                currentPerson.notes !== duplicatePerson.notes
            ) {
                notesMode = 'combine';
            } else {
                notesMode = currentPerson.notes ? 'current' : 'duplicate';
            }
        } catch (error) {
            showToast(error instanceof Error ? error.message : t('failedToLoadPersonForMerge'), 'error');
        } finally {
            isLoading = false;
        }
    }

    function sourcePerson(source: ValueSource): PersonDetailModel {
        return source === 'current' ? currentPerson! : duplicatePerson!;
    }

    function notesPreview(): string {
        if (!currentPerson || !duplicatePerson) return '';
        if (notesMode === 'combine') {
            return [currentPerson.notes, duplicatePerson.notes]
                .filter((note): note is string => !!note?.trim())
                .filter((note, index, notes) => notes.indexOf(note) === index)
                .join('\n\n');
        }
        return sourcePerson(notesMode).notes ?? '';
    }

    function requestReview() {
        if (!currentPerson || !duplicatePerson) return;
        if (currentPerson.photos.length + duplicatePerson.photos.length > 20) {
            showToast(t('mergeTooManyPhotos'), 'error');
            return;
        }
        showConfirmation = true;
    }

    async function confirmMerge() {
        if (!currentPerson || !duplicatePerson) return;
        const keep = keepPersonId === currentPerson.id ? currentPerson : duplicatePerson;
        const removed = keep.id === currentPerson.id ? duplicatePerson : currentPerson;
        const sourceIsRemoved = (source: ValueSource) => sourcePerson(source).id === removed.id;

        isSubmitting = true;
        try {
            await mergePersons(treeId, keep.id, {
                duplicatePersonId: removed.id,
                useDuplicateFirstName: sourceIsRemoved(fieldSources.firstName),
                useDuplicateLastName: sourceIsRemoved(fieldSources.lastName),
                useDuplicateBirthName: sourceIsRemoved(fieldSources.birthName),
                useDuplicateGender: sourceIsRemoved(fieldSources.gender),
                useDuplicateBirthDate: sourceIsRemoved(fieldSources.birthDate),
                useDuplicateDeathDate: sourceIsRemoved(fieldSources.deathDate),
                useDuplicateNotes: notesMode !== 'combine' && sourceIsRemoved(notesMode),
                combineNotes: notesMode === 'combine'
            });
            showToast(t('personsMerged'));
            onMerged(keep.id);
        } catch (error) {
            showToast(error instanceof Error ? error.message : t('failedToMergePersons'), 'error');
        } finally {
            isSubmitting = false;
        }
    }

    function handleKeydown(event: KeyboardEvent) {
        if (event.key === 'Escape' && !isSubmitting) {
            if (showConfirmation) {
                showConfirmation = false;
            } else {
                onCancel();
            }
        }
    }
</script>

<svelte:window onkeydown={handleKeydown} />

<button class="merge-backdrop" type="button" aria-label={t('cancel')} onclick={onCancel} disabled={isSubmitting}></button>

<dialog open class="merge-dialog" aria-modal="true" aria-labelledby="merge-title">
    <header>
        <h2 id="merge-title">{t('mergePersons')}</h2>
        <button type="button" class="close-button" aria-label={t('closePanel')} onclick={onCancel} disabled={isSubmitting}>×</button>
    </header>

    {#if isLoading}
        <p role="status">{t('loading')}</p>
    {:else if currentPerson}
        {#if showConfirmation && duplicatePerson}
            {@const survivor = keepPersonId === currentPerson.id ? currentPerson : duplicatePerson}
            <p>{t('mergeIrreversibleWarning', { name: formatName(survivor) })}</p>
            <div class="summary">
                <p><strong>{t('keepPerson')}:</strong> {formatName(survivor)} ({shortId(survivor.id)})</p>
                <p><strong>{t('mergeDuplicatePerson')}:</strong> {formatName(survivor.id === currentPerson.id ? duplicatePerson : currentPerson)} ({shortId(survivor.id === currentPerson.id ? duplicatePerson.id : currentPerson.id)})</p>
                <p><strong>{t('mergePhotos')}:</strong> {currentPerson.photos.length + duplicatePerson.photos.length}</p>
                <p><strong>{t('notes')}:</strong> {notesMode === 'combine' ? t('combineNotes') : formatName(sourcePerson(notesMode))}</p>
                <p>{t('mergeRelationshipsAndViews')}</p>
            </div>
            <div class="actions">
                <button type="button" class="btn btn-secondary" onclick={() => showConfirmation = false} disabled={isSubmitting}>
                    {t('back')}
                </button>
                <button type="button" class="btn btn-danger" onclick={confirmMerge} disabled={isSubmitting}>
                    {isSubmitting ? t('mergingPersons') : t('mergePersons')}
                </button>
            </div>
        {:else}
            {#if !duplicatePerson}
                <p>{t('findDuplicatePerson')}</p>
                <PersonSearch
                    {treeId}
                    excludePersonId={person.id}
                    limit={50}
                    large
                    placeholder={t('searchForPerson')}
                    onSelect={handleSelectDuplicate}
                />
            {:else}
                {@const currentPrimaryPhoto = currentPerson.photos.find(photo => photo.isPrimary)}
                {@const duplicatePrimaryPhoto = duplicatePerson.photos.find(photo => photo.isPrimary)}
                <p>{t('chooseSurvivingPerson')}</p>
                <div class="person-options">
                    <div class="person-card" class:person-card-active={keepPersonId === currentPerson.id}>
                        <label class="person-card-header">
                            <input type="radio" name="survivor" value={currentPerson.id} bind:group={keepPersonId} />
                            <div>
                                <span class="record-label">{t('currentPerson')}</span>
                                <h3>{formatName(currentPerson)}</h3>
                                <span class="record-id">{t('recordId', { id: shortId(currentPerson.id) })}</span>
                            </div>
                        </label>
                        <div class="person-card-content">
                            {#if currentPrimaryPhoto}
                                <img src={currentPrimaryPhoto.imageUrl} alt={formatName(currentPerson)} />
                            {:else}
                                <div class="person-avatar">{initials(currentPerson)}</div>
                            {/if}
                            <dl>
                                <div><dt>{t('gender')}</dt><dd>{formatFieldValue(currentPerson.gender)}</dd></div>
                                <div><dt>{t('birthDate')}</dt><dd>{formatFieldValue(currentPerson.birthDate)}</dd></div>
                                <div><dt>{t('deathDate')}</dt><dd>{formatFieldValue(currentPerson.deathDate)}</dd></div>
                                <div><dt>{t('parents')}</dt><dd>{summarizePeople(currentRelationships?.parents.map(item => item.person) ?? [])}</dd></div>
                                <div><dt>{t('spouses')}</dt><dd>{summarizePeople(currentRelationships?.spouses.map(item => item.person) ?? [])}</dd></div>
                                <div><dt>{t('children')}</dt><dd>{summarizePeople(currentRelationships?.children.map(item => item.person) ?? [])}</dd></div>
                            </dl>
                        </div>
                        {#if currentPerson.notes}
                            <details class="person-notes">
                                <summary>{t('notes')} - {t('expandToView')}</summary>
                                <div class="person-notes-content">{currentPerson.notes}</div>
                            </details>
                        {:else}
                            <p class="person-notes-empty"><strong>{t('notes')}:</strong> {t('notRecorded')}</p>
                        {/if}
                    </div>
                    <div class="person-card" class:person-card-active={keepPersonId === duplicatePerson.id}>
                        <label class="person-card-header">
                            <input type="radio" name="survivor" value={duplicatePerson.id} bind:group={keepPersonId} />
                            <div>
                                <span class="record-label">{t('matchedPerson')}</span>
                                <h3>{formatName(duplicatePerson)}</h3>
                                <span class="record-id">{t('recordId', { id: shortId(duplicatePerson.id) })}</span>
                            </div>
                        </label>
                        <div class="person-card-content">
                            {#if duplicatePrimaryPhoto}
                                <img src={duplicatePrimaryPhoto.imageUrl} alt={formatName(duplicatePerson)} />
                            {:else}
                                <div class="person-avatar">{initials(duplicatePerson)}</div>
                            {/if}
                            <dl>
                                <div><dt>{t('gender')}</dt><dd>{formatFieldValue(duplicatePerson.gender)}</dd></div>
                                <div><dt>{t('birthDate')}</dt><dd>{formatFieldValue(duplicatePerson.birthDate)}</dd></div>
                                <div><dt>{t('deathDate')}</dt><dd>{formatFieldValue(duplicatePerson.deathDate)}</dd></div>
                                <div><dt>{t('parents')}</dt><dd>{summarizePeople(duplicateRelationships?.parents.map(item => item.person) ?? [])}</dd></div>
                                <div><dt>{t('spouses')}</dt><dd>{summarizePeople(duplicateRelationships?.spouses.map(item => item.person) ?? [])}</dd></div>
                                <div><dt>{t('children')}</dt><dd>{summarizePeople(duplicateRelationships?.children.map(item => item.person) ?? [])}</dd></div>
                            </dl>
                        </div>
                        {#if duplicatePerson.notes}
                            <details class="person-notes">
                                <summary>{t('notes')} - {t('expandToView')}</summary>
                                <div class="person-notes-content">{duplicatePerson.notes}</div>
                            </details>
                        {:else}
                            <p class="person-notes-empty"><strong>{t('notes')}:</strong> {t('notRecorded')}</p>
                        {/if}
                    </div>
                </div>

                <div class="field-list">
                    {#each mergeFields as field (field.key)}
                        <label class="field-row">
                            <span>{t(field.label)}</span>
                            <select bind:value={fieldSources[field.key]}>
                                <option value="current">{formatFieldValue(valueFor(currentPerson, field.key))} - {recordLabel('current')}</option>
                                <option value="duplicate">{formatFieldValue(valueFor(duplicatePerson, field.key))} - {recordLabel('duplicate')}</option>
                            </select>
                        </label>
                    {/each}
                </div>

                <label class="field-row">
                    <span>{t('notes')}</span>
                    <select bind:value={notesMode}>
                        <option value="current">{recordLabel('current')}</option>
                        <option value="duplicate">{recordLabel('duplicate')}</option>
                        <option value="combine">{t('combineNotes')}</option>
                    </select>
                </label>
                {#if notesMode === 'combine'}
                    <div class="notes-preview">
                        <strong>{t('notesPreview')}</strong>
                        <pre>{notesPreview() || t('unknown')}</pre>
                    </div>
                {/if}
                <p class="photo-note">{t('mergePhotosLimit', { count: currentPerson.photos.length + duplicatePerson.photos.length })}</p>

                <div class="actions">
                    <button type="button" class="btn btn-secondary" onclick={onCancel}>{t('cancel')}</button>
                    <button type="button" class="btn btn-danger" onclick={requestReview}>{t('reviewMerge')}</button>
                </div>
            {/if}
        {/if}
    {/if}
</dialog>

<style>
    .merge-backdrop {
        position: fixed;
        inset: 0;
        z-index: 60;
        border: 0;
        background: rgb(0 0 0 / 0.55);
    }

    .merge-dialog {
        position: fixed;
        z-index: 61;
        inset: 50% auto auto 50%;
        transform: translate(-50%, -50%);
        width: min(94vw, 900px);
        min-height: min(42vh, 420px);
        max-height: 90vh;
        overflow-y: auto;
        margin: 0;
        border: 0;
        padding: 24px;
        border-radius: 12px;
        background: white;
        box-shadow: 0 20px 35px rgb(0 0 0 / 0.25);
    }

    header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        margin-bottom: 12px;
    }

    h2 {
        margin: 0;
        font-size: 1.25rem;
        font-weight: 600;
    }

    .close-button {
        border: 0;
        background: transparent;
        font-size: 1.5rem;
        cursor: pointer;
    }

    .person-options,
    .field-list {
        display: grid;
        gap: 10px;
        margin: 16px 0;
    }

    .field-row {
        display: grid;
        grid-template-columns: minmax(100px, 0.4fr) minmax(0, 1fr);
        align-items: center;
        gap: 12px;
        font-size: 0.875rem;
    }

    .person-options {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .person-card {
        min-width: 0;
        padding: 14px;
        border: 1px solid var(--color-neutral-200);
        border-radius: 10px;
        background: white;
    }

    .person-card-active {
        border-color: var(--color-primary-500);
        box-shadow: 0 0 0 2px var(--color-primary-100);
    }

    .person-card-header {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        cursor: pointer;
    }

    .person-card-header h3 {
        margin: 2px 0;
        font-size: 1rem;
        font-weight: 600;
    }

    .record-label,
    .record-id {
        display: block;
        color: var(--color-neutral-600);
        font-size: 0.75rem;
    }

    .person-card-content {
        display: grid;
        grid-template-columns: 64px minmax(0, 1fr);
        gap: 12px;
        margin-top: 12px;
    }

    .person-card-content img,
    .person-avatar {
        width: 64px;
        height: 64px;
        border-radius: 8px;
        object-fit: cover;
    }

    .person-avatar {
        display: grid;
        place-items: center;
        background: var(--color-neutral-100);
        color: var(--color-neutral-700);
        font-weight: 600;
    }

    .person-card-content dl {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px 12px;
        min-width: 0;
        margin: 0;
    }

    .person-card-content dt {
        color: var(--color-neutral-500);
        font-size: 0.7rem;
    }

    .person-card-content dd {
        margin: 2px 0 0;
        overflow-wrap: anywhere;
        font-size: 0.8rem;
    }

    .person-notes,
    .person-notes-empty {
        margin: 12px 0 0;
        padding-top: 10px;
        border-top: 1px solid var(--color-neutral-200);
        font-size: 0.8125rem;
    }

    .person-notes summary {
        color: var(--color-neutral-700);
        font-weight: 500;
        cursor: pointer;
    }

    .person-notes-content {
        max-height: 140px;
        margin-top: 8px;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        color: var(--color-neutral-700);
    }

    .field-row select {
        width: 100%;
        min-width: 0;
        padding: 8px;
        border: 1px solid var(--color-neutral-300);
        border-radius: 6px;
        background: white;
    }

    .notes-preview,
    .summary {
        margin: 12px 0;
        padding: 12px;
        border-radius: 8px;
        background: var(--color-neutral-50);
        font-size: 0.875rem;
    }

    .notes-preview pre {
        max-height: 120px;
        overflow: auto;
        white-space: pre-wrap;
        font: inherit;
    }

    .photo-note {
        color: var(--color-neutral-600);
        font-size: 0.8125rem;
    }

    .actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 20px;
    }

    @media (max-width: 520px) {
        .merge-dialog {
            padding: 18px;
            min-height: 0;
        }

        .field-row {
            grid-template-columns: 1fr;
            gap: 4px;
        }

        .person-options {
            grid-template-columns: 1fr;
        }

        .person-card-content {
            grid-template-columns: 48px minmax(0, 1fr);
        }

        .person-card-content img,
        .person-avatar {
            width: 48px;
            height: 48px;
        }
    }
</style>
