<script lang="ts">
    import type { PersonDetailModel, PersonPhotoModel } from '$lib/types/api';
    import { createPerson, updatePerson, deletePhoto, setPrimaryPhoto } from '$lib/api/persons';
    import { t } from '$lib/i18n.svelte';

    interface Props {
        treeId: string;
        person?: PersonDetailModel;
        onClose: () => void;
        onSave: (person: PersonDetailModel) => void;
    }

    let { treeId, person, onClose, onSave }: Props = $props();

    const isEditMode = $derived(!!person);

    let firstName = $state('');
    let lastName = $state('');
    let birthName = $state('');
    let gender = $state('Unknown');
    let birthDate = $state('');
    let deathDate = $state('');
    let notes = $state('');
    let existingPhotos = $state<PersonPhotoModel[]>([]);
    let newPhotos = $state<File[]>([]);
    let isSubmitting = $state(false);
    let error = $state<string | null>(null);

    const genderOptions = ['Male', 'Female', 'Other', 'Unknown'];

    $effect(() => {
        firstName = person?.firstName ?? '';
        lastName = person?.lastName ?? '';
        birthName = person?.birthName ?? '';
        gender = person?.gender ?? 'Unknown';
        birthDate = person?.birthDate ?? '';
        deathDate = person?.deathDate ?? '';
        notes = person?.notes ?? '';
        existingPhotos = person?.photos ?? [];
        newPhotos = [];
        error = null;
    });

    function handleKeydown(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            onClose();
        }
    }

    function handleFileChange(event: Event) {
        const input = event.target as HTMLInputElement;
        if (input.files) {
            const files = Array.from(input.files);
            const totalPhotos = existingPhotos.length + newPhotos.length + files.length;
            if (totalPhotos > 20) {
                error = t('cannotExceedPhotos');
                return;
            }
            newPhotos = [...newPhotos, ...files];
        }
    }

    function removeNewPhoto(index: number) {
        newPhotos = newPhotos.filter((_, i) => i !== index);
    }

    async function handleDeleteExistingPhoto(photoId: string) {
        if (!person) return;
        try {
            await deletePhoto(treeId, person.id, photoId);
            existingPhotos = existingPhotos.filter(p => p.id !== photoId);
        } catch (e) {
            error = t('failedToDeletePhoto');
        }
    }

    async function handleSetPrimary(photoId: string) {
        if (!person) return;
        try {
            await setPrimaryPhoto(treeId, person.id, photoId);
            existingPhotos = existingPhotos.map(p => ({
                ...p,
                isPrimary: p.id === photoId
            }));
        } catch (e) {
            error = t('failedToSetPrimaryPhoto');
        }
    }

    async function handleSubmit(event: Event) {
        event.preventDefault();
        error = null;
        isSubmitting = true;

        try {
            const data = {
                firstName: firstName || undefined,
                lastName: lastName || undefined,
                birthName: birthName || undefined,
                gender: gender,
                birthDate: birthDate || undefined,
                deathDate: deathDate || undefined,
                notes: notes || undefined,
                photos: newPhotos.length > 0 ? newPhotos : undefined
            };

            let result: PersonDetailModel;
            if (isEditMode && person) {
                result = await updatePerson(treeId, person.id, data);
            } else {
                result = await createPerson(treeId, data);
            }
            onSave(result);
        } catch (e) {
            error = e instanceof Error ? e.message : t('anErrorOccurred');
        } finally {
            isSubmitting = false;
        }
    }
</script>

<svelte:window onkeydown={handleKeydown} />

<button
    class="panel-backdrop"
    onclick={onClose}
    aria-label={t('closePanel')}
></button>

<div class="form-panel" role="dialog" aria-modal="true" aria-label={isEditMode ? t('editPerson') : t('addPersonTitle')}>
    <header class="panel-header">
        <h3>{isEditMode ? t('editPerson') : t('addPersonTitle')}</h3>
        <button class="close-btn" onclick={onClose} aria-label={t('closePanel')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
        </button>
    </header>

    <form class="panel-content" onsubmit={handleSubmit}>
        <div class="form-group">
            <label for="firstName">{t('firstName')}</label>
            <input
                type="text"
                id="firstName"
                bind:value={firstName}
                maxlength={100}
                placeholder={t('enterPersonFirstName')}
            />
        </div>

        <div class="form-group">
            <label for="lastName">{t('lastName')}</label>
            <input
                type="text"
                id="lastName"
                bind:value={lastName}
                maxlength={100}
                placeholder={t('enterPersonLastName')}
            />
        </div>

        <div class="form-group">
            <label for="birthName">{t('birthName')}</label>
            <input
                type="text"
                id="birthName"
                bind:value={birthName}
                maxlength={100}
                placeholder={t('enterBirthName')}
            />
        </div>

        <div class="form-group">
            <label for="gender">{t('gender')}</label>
            <select id="gender" bind:value={gender}>
                {#each genderOptions as option}
                    <option value={option}>{t(option.toLowerCase() === 'unknown' ? 'unknownGender' : option.toLowerCase() as 'male' | 'female' | 'other')}</option>
                {/each}
            </select>
        </div>

        <div class="form-group">
            <label for="birthDate">{t('birthDate')}</label>
            <input
                type="text"
                id="birthDate"
                bind:value={birthDate}
                placeholder="YYYY / YYYY-MM-DD"
            />
            <span class="helper-text">{t('yearDateHelp')}</span>
        </div>

        <div class="form-group">
            <label for="deathDate">{t('deathDate')}</label>
            <input
                type="text"
                id="deathDate"
                bind:value={deathDate}
                placeholder="YYYY / YYYY-MM-DD"
            />
            <span class="helper-text">{t('stillLivingHelp')}</span>
        </div>

        <div class="form-group">
            <label for="notes">{t('notes')}</label>
            <textarea
                id="notes"
                bind:value={notes}
                maxlength={10000}
                rows={4}
                placeholder={t('notesPlaceholder')}
            ></textarea>
        </div>

        <div class="form-group">
            <label for="photos">{t('photos')}</label>
            {#if existingPhotos.length > 0}
                <div class="photo-grid">
                    {#each existingPhotos as photo}
                        <div class="photo-item">
                            <img src={photo.imageUrl} alt={t('uploadedPortrait')} />
                            {#if photo.isPrimary}
                                <span class="primary-badge">{t('primary')}</span>
                            {/if}
                            <div class="photo-actions">
                                {#if !photo.isPrimary}
                                    <button
                                        type="button"
                                        class="photo-action-btn"
                                        onclick={() => handleSetPrimary(photo.id)}
                                        title={t('setAsPrimary')}
                                    >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                                        </svg>
                                    </button>
                                {/if}
                                <button
                                    type="button"
                                    class="photo-action-btn danger"
                                    onclick={() => handleDeleteExistingPhoto(photo.id)}
                                    title={t('deletePhoto')}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <polyline points="3 6 5 6 21 6" />
                                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}

            {#if newPhotos.length > 0}
                <div class="new-photos">
                    <span class="new-photos-label">{t('newPhotosToUpload')}</span>
                    <ul class="new-photos-list">
                        {#each newPhotos as file, index}
                            <li>
                                {file.name}
                                <button type="button" class="remove-btn" onclick={() => removeNewPhoto(index)} aria-label={t('removePhoto')}>×</button>
                            </li>
                        {/each}
                    </ul>
                </div>
            {/if}

            <input
                type="file"
                id="photos"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onchange={handleFileChange}
            />
            <span class="helper-text">{t('photoHelp')}</span>
        </div>

        {#if error}
            <div class="error-banner">{error}</div>
        {/if}

        <div class="form-actions">
            <button type="button" class="btn btn-secondary" onclick={onClose} disabled={isSubmitting}>
                {t('cancel')}
            </button>
            <button type="submit" class="btn btn-primary" disabled={isSubmitting}>
                {#if isSubmitting}
                    {t('saving')}
                {:else}
                    {isEditMode ? t('saveChanges') : t('addPerson')}
                {/if}
            </button>
        </div>
    </form>
</div>

<style>
    .panel-backdrop {
        position: fixed;
        inset: 0;
        background-color: rgb(0 0 0 / 0.3);
        z-index: 40;
        border: none;
        cursor: default;
        animation: fadeIn 200ms ease-out;
    }

    @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
    }

    .form-panel {
        position: fixed;
        top: 0;
        right: 0;
        width: 100%;
        max-width: 480px;
        height: 100%;
        background-color: white;
        border-left: 1px solid var(--color-neutral-200);
        box-shadow: -4px 0 6px -1px rgb(0 0 0 / 0.1);
        z-index: 50;
        display: flex;
        flex-direction: column;
        animation: slideIn 200ms ease-out;
    }

    @keyframes slideIn {
        from { transform: translateX(100%); }
        to { transform: translateX(0); }
    }

    .panel-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 20px 24px;
        border-bottom: 1px solid var(--color-neutral-200);
    }

    .panel-header h3 {
        margin: 0;
        font-size: 1.25rem;
        font-weight: 600;
        color: var(--color-neutral-900);
    }

    .close-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 8px;
        border: none;
        background-color: transparent;
        color: var(--color-neutral-500);
        cursor: pointer;
        transition: all 150ms;
    }

    .close-btn:hover {
        background-color: var(--color-neutral-100);
        color: var(--color-neutral-700);
    }

    .panel-content {
        flex: 1;
        padding: 24px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 20px;
    }

    .error-banner {
        padding: 12px 16px;
        background-color: var(--color-error-50, #fef2f2);
        border: 1px solid var(--color-error-200, #fecaca);
        border-radius: 8px;
        color: var(--color-error-700, #b91c1c);
        font-size: 0.875rem;
    }

    .form-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    .form-group label {
        font-size: 0.875rem;
        font-weight: 500;
        color: var(--color-neutral-700);
    }

    .form-group input,
    .form-group select,
    .form-group textarea {
        padding: 10px 14px;
        border: 1px solid var(--color-neutral-300);
        border-radius: 8px;
        font-size: 0.875rem;
        transition: border-color 150ms, box-shadow 150ms;
    }

    .form-group input:focus,
    .form-group select:focus,
    .form-group textarea:focus {
        outline: none;
        border-color: var(--color-primary-500);
        box-shadow: 0 0 0 3px var(--color-primary-100);
    }

    .helper-text {
        font-size: 0.75rem;
        color: var(--color-neutral-500);
    }

    .photo-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 12px;
    }

    .photo-item {
        position: relative;
        aspect-ratio: 1;
        border-radius: 8px;
        overflow: hidden;
    }

    .photo-item img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .primary-badge {
        position: absolute;
        top: 4px;
        left: 4px;
        padding: 2px 6px;
        background-color: var(--color-primary-500);
        color: white;
        font-size: 0.625rem;
        font-weight: 600;
        border-radius: 4px;
        text-transform: uppercase;
    }

    .photo-actions {
        position: absolute;
        bottom: 4px;
        right: 4px;
        display: flex;
        gap: 4px;
    }

    .photo-action-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border: none;
        border-radius: 4px;
        background-color: rgba(255, 255, 255, 0.9);
        color: var(--color-neutral-700);
        cursor: pointer;
        transition: all 150ms;
    }

    .photo-action-btn:hover {
        background-color: white;
    }

    .photo-action-btn.danger:hover {
        color: var(--color-error-600, #dc2626);
    }

    .new-photos {
        padding: 12px;
        background-color: var(--color-neutral-50);
        border-radius: 8px;
        margin-bottom: 12px;
    }

    .new-photos-label {
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--color-neutral-600);
    }

    .new-photos-list {
        margin: 8px 0 0;
        padding: 0;
        list-style: none;
    }

    .new-photos-list li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 6px 0;
        font-size: 0.875rem;
        color: var(--color-neutral-700);
    }

    .remove-btn {
        width: 20px;
        height: 20px;
        border: none;
        border-radius: 50%;
        background-color: var(--color-neutral-200);
        color: var(--color-neutral-600);
        font-size: 14px;
        cursor: pointer;
        transition: all 150ms;
    }

    .remove-btn:hover {
        background-color: var(--color-error-100);
        color: var(--color-error-600);
    }

    .form-actions {
        display: flex;
        gap: 12px;
        justify-content: flex-end;
        margin-top: auto;
        padding-top: 24px;
        border-top: 1px solid var(--color-neutral-200);
    }
</style>
