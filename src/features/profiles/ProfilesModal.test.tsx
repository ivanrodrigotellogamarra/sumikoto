import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_OPTIONS } from '../../core/storage';
import { createWebDevPlatformAdapter, resetPlatform, setPlatform } from '../../platform';
import type { Profile } from '../../types/app';
import { ProfilesModal } from './ProfilesModal';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

const PROFILES: Profile[] = [
  {
    id: 'p1',
    name: 'Aoi',
    seal: { glyph: '墨', color: '#9e2a20' },
    createdAt: '2026-01-01T00:00:00.000Z',
    lastStudiedAt: '2026-01-01T00:00:00.000Z',
    srsMap: {},
    learnedWords: [],
    activeDeckId: 'builtin',
    studyStep: 0,
  },
];

describe('ProfilesModal', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    setPlatform(createWebDevPlatformAdapter());
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playWrong').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playKanjiTransform').mockImplementation(() => {});
  });

  afterEach(() => {
    resetPlatform();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates empty name and creates a profile on mandatory welcome screen', async () => {
    const onCreateProfile = vi.fn(async (params: { name: string; seal: Profile['seal'] }) => ({
      ...PROFILES[0],
      id: 'p_created',
      name: params.name,
      seal: params.seal,
    }));
    const onClose = vi.fn();

    render(
      <ProfilesModal
        profiles={[]}
        activeProfileId={null}
        totalBuiltinCount={200}
        options={{ ...DEFAULT_OPTIONS }}
        mandatory
        onClose={onClose}
        onCreateProfile={onCreateProfile}
        onSelectProfile={vi.fn(async () => {})}
        onUpdateProfile={vi.fn(async () => {})}
        onResetProgress={vi.fn(async () => {})}
        onDeleteProfile={vi.fn(async () => {})}
        onImportProfileBackup={vi.fn(async () => PROFILES[0])}
        onStartSrsReview={vi.fn(async () => {})}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Crear perfil y comenzar →' }));
    expect(screen.getByText('Escribe un nombre para el perfil.')).toBeInTheDocument();
    expect(onCreateProfile).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Ej. Iván, Sofía...'), {
      target: { value: 'Ren' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear perfil y comenzar →' }));

    await waitFor(() => {
      expect(onCreateProfile).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ren' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports renaming and double-confirmation delete in split view', async () => {
    const onUpdateProfile = vi.fn(async () => {});
    const onDeleteProfile = vi.fn(async () => {});

    render(
      <ProfilesModal
        profiles={PROFILES}
        activeProfileId="p1"
        totalBuiltinCount={200}
        options={{ ...DEFAULT_OPTIONS }}
        onClose={vi.fn()}
        onCreateProfile={vi.fn(async () => PROFILES[0])}
        onSelectProfile={vi.fn(async () => {})}
        onUpdateProfile={onUpdateProfile}
        onResetProgress={vi.fn(async () => {})}
        onDeleteProfile={onDeleteProfile}
        onImportProfileBackup={vi.fn(async () => PROFILES[0])}
        onStartSrsReview={vi.fn(async () => {})}
      />,
    );

    const nameInput = screen.getByPlaceholderText('Nombre de la persona...');
    await waitFor(() => expect(nameInput).toHaveValue('Aoi'));

    fireEvent.change(nameInput, { target: { value: 'Sora' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => {
      expect(onUpdateProfile).toHaveBeenCalledWith('p1', expect.objectContaining({ name: 'Sora' }));
    });

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(onDeleteProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar definitivo' }));
    await waitFor(() => {
      expect(onDeleteProfile).toHaveBeenCalledWith('p1');
    });
  });

  it('merges a backup JSON file into the selected profile via Sincronizar PC', async () => {
    const onMergeProfileBackup = vi.fn(async () => ({
      merged: PROFILES[0],
      summary: { srsMerged: 4, decksAdded: 1, decksUpdated: 2, kanjiMasteredAdded: 3 },
    }));
    render(
      <ProfilesModal
        profiles={PROFILES}
        activeProfileId="p1"
        totalBuiltinCount={100}
        options={DEFAULT_OPTIONS}
        onClose={vi.fn()}
        onCreateProfile={vi.fn(async () => PROFILES[0])}
        onSelectProfile={vi.fn(async () => {})}
        onUpdateProfile={vi.fn(async () => {})}
        onResetProgress={vi.fn(async () => {})}
        onDeleteProfile={vi.fn(async () => {})}
        onImportProfileBackup={vi.fn(async () => PROFILES[0])}
        onMergeProfileBackup={onMergeProfileBackup}
        onStartSrsReview={vi.fn(async () => {})}
      />,
    );

    const syncBtn = await screen.findByRole('button', { name: 'Sincronizar PC' });
    expect(syncBtn).toBeInTheDocument();

    const fileInput = screen.getByLabelText('Seleccionar respaldo para sincronizar');
    const file = new File(['{"format":"sumikoto-profile-backup"}'], 'sync.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', {
      value: async () => '{"format":"sumikoto-profile-backup"}',
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(onMergeProfileBackup).toHaveBeenCalledWith(
        'p1',
        '{"format":"sumikoto-profile-backup"}',
      );
      expect(
        screen.getByText(/Sincronizado en «Aoi»: \+4 palabras SRS, \+1 mazos nuevos, 2 mazos actualizados\./),
      ).toBeInTheDocument();
    });
  });
});
