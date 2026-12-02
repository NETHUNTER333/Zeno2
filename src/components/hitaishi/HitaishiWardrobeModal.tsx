import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check, Film, ImagePlus, Layers, Loader2, Play, Shirt, Sliders,
  Trash2, Upload, Users, Wand2, X,
} from 'lucide-react';
import {
  HITAISHI_BACKGROUNDS,
  HITAISHI_CATALOG,
  HITAISHI_MOTION_PRESETS,
  HITAISHI_WARDROBE_AURAS,
  HITAISHI_WARDROBE_LOOKS,
  type HitaishiActionId,
  type HitaishiCatalogCharacter,
  type HitaishiLoopMotionId,
  type HitaishiStageCharacter,
  type HitaishiWardrobeAuraId,
  type HitaishiWardrobeLookId,
  type Keshin2dRigConfig,
} from './hitaishiCatalog';
import {
  compressPortraitToDataUrl,
  storedCustomToCatalog,
  type StoredCustomCharacter,
  type StoredVrmaClip,
} from './hitaishiCustomStore';
import { getAuthHeaders } from '../../lib/firebase';
import { apiUrl } from '../../lib/apiBase';

export type WardrobeTabId = 'wardrobe' | 'cast' | 'create' | 'upload';

interface HitaishiWardrobeModalProps {
  open: boolean;
  initialTab?: WardrobeTabId;
  onClose: () => void;
  character: HitaishiStageCharacter;
  backgroundId: string;
  onChangeBackground: (id: string) => void;
  customCharacters: StoredCustomCharacter[];
  vrmaClips: StoredVrmaClip[];
  onSelectCharacter: (cat: HitaishiCatalogCharacter, stored?: StoredCustomCharacter) => void;
  onDeleteCustomCharacter: (id: string) => void;
  onCreatedCustomCharacter: (record: StoredCustomCharacter) => void;
  onUpdateCharacter: (patch: Partial<HitaishiStageCharacter>) => void;
  onSaveVrmaClip: (clip: StoredVrmaClip) => void;
  onDeleteVrmaClip: (id: string) => void;
  onTriggerGesture: (actionId: HitaishiActionId) => void;
}

const PROMPT_PRESETS = [
  {
    label: 'Cyber Hacker',
    name: 'Kira',
    prompt: 'Stylish cyberpunk netrunner girl with glowing cyan visor pushed up on silver bob hair, dark techwear jacket with neon seams, sharp playful eyes',
    style: 'Anime 2.5D VTuber',
    gender: 'female' as const,
  },
  {
    label: 'Shrine Maiden',
    name: 'Miko',
    prompt: 'Gentle modern fox-spirit shrine maiden with warm amber eyes, flowing dark hair with crimson ribbon, white and red haori jacket, serene smile',
    style: 'Anime 2.5D VTuber',
    gender: 'female' as const,
  },
  {
    label: 'Midnight DJ',
    name: 'Ren',
    prompt: 'Cool lo-fi street DJ guy with messy midnight blue hair, wireless headphones around neck, oversized charcoal streetwear hoodie, relaxed confident smirk',
    style: 'Anime 2.5D VTuber',
    gender: 'male' as const,
  },
  {
    label: 'Starlight Scholar',
    name: 'Lyra',
    prompt: 'Dreamy celestial astronomer girl with round gold glasses, wavy violet hair with star hairpins, navy academic cardigan, warm curious expression',
    style: 'Soft Watercolor Cel',
    gender: 'female' as const,
  },
];

const ART_STYLES = [
  'Anime 2.5D VTuber',
  'Cel-Shaded Illustration',
  'Cyberpunk Neon Art',
  'Soft Watercolor Cel',
];

export const HitaishiWardrobeModal: React.FC<HitaishiWardrobeModalProps> = ({
  open,
  initialTab = 'wardrobe',
  onClose,
  character,
  backgroundId,
  onChangeBackground,
  customCharacters,
  vrmaClips,
  onSelectCharacter,
  onDeleteCustomCharacter,
  onCreatedCustomCharacter,
  onUpdateCharacter,
  onSaveVrmaClip,
  onDeleteVrmaClip,
  onTriggerGesture,
}) => {
  const [activeTab, setActiveTab] = useState<WardrobeTabId>(initialTab);
  const [castFilter, setCastFilter] = useState<'all' | 'custom' | '2.5d-half' | '2.5d-full' | '3d-studio'>('all');

  const [promptText, setPromptText] = useState('');
  const [promptName, setPromptName] = useState('');
  const [promptStyle, setPromptStyle] = useState(ART_STYLES[0]);
  const [promptGender, setPromptGender] = useState<'female' | 'male'>('female');
  const [promptFraming, setPromptFraming] = useState<'portrait' | 'full'>('portrait');
  const [creatingPrompt, setCreatingPrompt] = useState(false);
  const [createStatusText, setCreateStatusText] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadKind, setUploadKind] = useState<'image' | 'vrm' | 'livliv' | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadAutoAnalyze, setUploadAutoAnalyze] = useState(true);
  const [uploadGender, setUploadGender] = useState<'female' | 'male'>('female');
  const [processingUpload, setProcessingUpload] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  const vrmaUploadInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  const customCatalogItems = useMemo(
    () => customCharacters.map((rec) => ({ rec, cat: storedCustomToCatalog(rec) })),
    [customCharacters]
  );

  const filteredCast = useMemo(() => {
    const builtIn = HITAISHI_CATALOG.map((cat) => ({ cat, rec: undefined as StoredCustomCharacter | undefined }));
    const all = [...customCatalogItems, ...builtIn];
    if (castFilter === 'all') return all;
    if (castFilter === 'custom') return customCatalogItems;
    return builtIn.filter((item) => item.cat.category === castFilter);
  }, [castFilter, customCatalogItems]);

  const isKeshin2d = character.format === 'keshin2d' || character.format === 'png';
  const isVrm = character.format === 'vrm';
  const keshinCfg: Keshin2dRigConfig = character.keshinConfig || {
    eyeLevel: 0.34,
    mouthLevel: 0.48,
    swayIntensity: 1.0,
    edgeFeather: 0.52,
  };

  const handleGeneratePromptCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promptText.trim();
    if (cleaned.length < 3 || creatingPrompt) return;
    setCreateError(null);
    setCreatingPrompt(true);
    setCreateStatusText('Designing persona & generating 2.5D portrait...');
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(apiUrl('/api/hitaishi/create-character'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'prompt',
          prompt: cleaned,
          name: promptName.trim() || undefined,
          artStyle: promptStyle,
          voiceGender: promptGender,
          framing: promptFraming,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.character) {
        throw new Error(data?.error || 'Could not generate character right now.');
      }
      setCreateStatusText('Building live 2.5D Keshin mesh rig...');
      const c = data.character;
      const record: StoredCustomCharacter = {
        id: `custom-prompt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: c.name || promptName.trim() || 'Aria',
        tagline: c.tagline || `${promptStyle} Companion`,
        format: 'keshin2d',
        fullBody: Boolean(c.fullBody),
        avatarDataUrl: c.portraitDataUrl,
        modelDataUrl: c.portraitDataUrl,
        accentColor: c.accentColor || '#8B5CF6',
        voicePitch: c.voicePitch || 1.08,
        voiceRate: c.voiceRate || 1.02,
        voiceGender: c.voiceGender === 'male' ? 'male' : 'female',
        persona: c.persona || cleaned,
        style: c.speakingStyle || 'Warm, vivid, natural companion voice.',
        greetingLines: Array.isArray(c.greetingLines) && c.greetingLines.length > 0
          ? c.greetingLines
          : [`Hey! I'm ${c.name || 'your new companion'}. Let's hang out on stage!`],
        createdAt: Date.now(),
        source: 'prompt',
        keshinConfig: c.keshinConfig || {
          eyeLevel: promptFraming === 'full' ? 0.24 : 0.34,
          mouthLevel: promptFraming === 'full' ? 0.33 : 0.48,
          swayIntensity: 1.0,
          edgeFeather: 0.56,
        },
      };
      onCreatedCustomCharacter(record);
      setPromptText('');
      setPromptName('');
      onClose();
    } catch (err: any) {
      setCreateError(err?.message || 'Character generation failed. Please try again.');
    } finally {
      setCreatingPrompt(false);
      setCreateStatusText('');
    }
  };

  const handlePickedUploadFile = async (file: File) => {
    setUploadError(null);
    const lower = file.name.toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 22);

    if (lower.endsWith('.vrma')) {
      const clip: StoredVrmaClip = {
        id: `vrma-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: baseName || 'Custom Motion',
        blob: file,
        createdAt: Date.now(),
      };
      onSaveVrmaClip(clip);
      onUpdateCharacter({
        loopMotion: isVrm ? 'vrma' : 'groove',
        activeVrmaBlob: file,
        activeVrmaName: clip.name,
      });
      setActiveTab('wardrobe');
      return;
    }

    if (lower.endsWith('.vrm')) {
      setUploadFile(file);
      setUploadKind('vrm');
      setUploadPreviewUrl(null);
      if (!uploadName) setUploadName(baseName || 'VRM Avatar');
      return;
    }

    if (lower.endsWith('.livliv') || lower.endsWith('.json')) {
      setUploadFile(file);
      setUploadKind('livliv');
      setUploadPreviewUrl(null);
      if (!uploadName) setUploadName(baseName || 'LivLiv Rig');
      return;
    }

    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp)$/i.test(lower)) {
      setUploadError('Unsupported file. Upload PNG, JPG, WebP, VRM, VRMA, or LIVLIV.');
      return;
    }

    if (file.size > 12 * 1024 * 1024) {
      setUploadError('Image exceeds 12 MB. Please choose a smaller portrait.');
      return;
    }

    try {
      const dataUrl = await compressPortraitToDataUrl(file, 1024);
      setUploadFile(file);
      setUploadKind('image');
      setUploadPreviewUrl(dataUrl);
      if (!uploadName) setUploadName(baseName || 'Custom Companion');
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to read image');
    }
  };

  const handleConfirmUploadCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !uploadKind || processingUpload) return;
    setUploadError(null);
    setProcessingUpload(true);

    try {
      if (uploadKind === 'vrm' || uploadKind === 'livliv') {
        const record: StoredCustomCharacter = {
          id: `custom-${uploadKind}-${Date.now()}`,
          name: uploadName.trim() || uploadFile.name.replace(/\.[^.]+$/, '').slice(0, 20) || 'Custom Avatar',
          tagline: uploadKind === 'vrm' ? '3D VRM · VRMA Ready' : 'Imported 2.5D LivLiv',
          format: uploadKind === 'vrm' ? 'vrm' : 'livliv',
          fullBody: uploadKind === 'vrm',
          avatarDataUrl: '/hitaishi-assets/characters/n01/avatar.webp',
          modelBlob: uploadFile,
          modelFileName: uploadFile.name,
          accentColor: '#6366F1',
          voicePitch: uploadGender === 'male' ? 0.92 : 1.1,
          voiceRate: 1.0,
          voiceGender: uploadGender,
          persona:
            uploadNotes.trim() ||
            `${uploadName.trim() || 'This companion'} is a custom ${uploadKind.toUpperCase()} interactive avatar on Hitaishi Stage.`,
          style: 'Expressive, natural, friendly companion.',
          greetingLines: [
            `Hey! ${uploadName.trim() || 'Your avatar'} is live on stage${uploadKind === 'vrm' ? '—ready for VRMA motions and chat!' : '!'}`,
          ],
          createdAt: Date.now(),
          source: uploadKind,
        };
        onCreatedCustomCharacter(record);
        setUploadFile(null);
        setUploadKind(null);
        setUploadPreviewUrl(null);
        setUploadName('');
        setUploadNotes('');
        onClose();
        return;
      }

      const dataUrl = uploadPreviewUrl || (await compressPortraitToDataUrl(uploadFile, 1024));
      let analyzed: any = null;

      if (uploadAutoAnalyze) {
        try {
          const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch(apiUrl('/api/hitaishi/create-character'), {
            method: 'POST',
            headers,
            body: JSON.stringify({
              mode: 'image',
              imageBase64: dataUrl,
              mimeType,
              name: uploadName.trim() || undefined,
              prompt: uploadNotes.trim() || undefined,
              voiceGender: uploadGender,
            }),
          });
          if (res.ok) {
            const d = await res.json();
            analyzed = d?.character || null;
          }
        } catch {}
      }

      const finalName = uploadName.trim() || analyzed?.name || 'Keshin';
      const finalGender: 'female' | 'male' =
        analyzed?.voiceGender === 'male'
          ? 'male'
          : analyzed?.voiceGender === 'female'
          ? 'female'
          : uploadGender;

      const record: StoredCustomCharacter = {
        id: `custom-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        tagline: analyzed?.tagline || 'Live 2.5D Portrait',
        format: 'keshin2d',
        fullBody: false,
        avatarDataUrl: dataUrl,
        modelDataUrl: dataUrl,
        accentColor: analyzed?.accentColor || '#8B5CF6',
        voicePitch: analyzed?.voicePitch || (finalGender === 'male' ? 0.92 : 1.12),
        voiceRate: analyzed?.voiceRate || 1.02,
        voiceGender: finalGender,
        persona:
          analyzed?.persona ||
          (uploadNotes.trim()
            ? `${finalName} is a custom live 2.5D companion. ${uploadNotes.trim()}`
            : `${finalName} is a custom live 2.5D character brought to life on Hitaishi Stage.`),
        style: analyzed?.speakingStyle || 'Expressive, conversational, and warm (1-2 sentences).',
        greetingLines:
          Array.isArray(analyzed?.greetingLines) && analyzed.greetingLines.length > 0
            ? analyzed.greetingLines
            : [`Hey! I'm ${finalName}—animated live in 2.5D right here on stage!`],
        createdAt: Date.now(),
        source: 'image',
        keshinConfig: analyzed?.keshinConfig || {
          eyeLevel: 0.34,
          mouthLevel: 0.48,
          swayIntensity: 1.0,
          edgeFeather: 0.48,
        },
      };
      onCreatedCustomCharacter(record);
      setUploadFile(null);
      setUploadKind(null);
      setUploadPreviewUrl(null);
      setUploadName('');
      setUploadNotes('');
      onClose();
    } catch (err: any) {
      setUploadError(err?.message || 'Could not import character.');
    } finally {
      setProcessingUpload(false);
    }
  };

  const handleVrmaFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 26) || 'VRMA Clip';
    const clip: StoredVrmaClip = {
      id: `vrma-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: baseName,
      blob: file,
      createdAt: Date.now(),
    };
    onSaveVrmaClip(clip);
    onUpdateCharacter({
      loopMotion: isVrm ? 'vrma' : 'groove',
      activeVrmaBlob: file,
      activeVrmaName: clip.name,
    });
    e.target.value = '';
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/65 backdrop-blur-xs"
          />

          <motion.section
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-4 z-50 w-full sm:max-w-[474px] max-h-[84dvh] rounded-t-[30px] sm:rounded-[30px] bg-[#0b0b10]/96 backdrop-blur-3xl border border-white/[0.12] text-white shadow-[0_-18px_70px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden"
            aria-label="Hitaishi Wardrobe & Character Studio"
          >
            <input
              ref={vrmaUploadInputRef}
              type="file"
              accept=".vrma"
              onChange={handleVrmaFilePicked}
              className="hidden"
            />
            <input
              ref={imageUploadInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.vrm,.vrma,.livliv,.json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handlePickedUploadFile(f);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="px-5 pt-4 pb-3 border-b border-white/[0.08] shrink-0 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={character.avatarUrl}
                    alt={character.name}
                    className="w-9 h-9 rounded-full object-cover border border-white/20 bg-black shrink-0"
                  />
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold tracking-tight text-white truncate">
                      Wardrobe Studio
                    </h2>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {character.name} · {character.format === 'keshin2d' ? 'Live 2.5D Rig' : character.format === 'vrm' ? '3D VRM · VRMA' : character.format === '3d-procedural' ? '3D Studio' : '2.5D LivLiv'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Wardrobe"
                  className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-white/[0.05] border border-white/[0.08]">
                {([
                  { id: 'wardrobe', label: 'Wardrobe', Icon: Shirt },
                  { id: 'cast', label: 'Cast', Icon: Users },
                  { id: 'create', label: 'Prompt', Icon: Wand2 },
                  { id: 'upload', label: 'Upload', Icon: ImagePlus },
                ] as const).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`min-h-[34px] px-2 rounded-full text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      activeTab === id
                        ? 'bg-white text-zinc-950 font-semibold shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {activeTab === 'wardrobe' && (
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Style &amp; Lighting Look</span>
                      <span className="text-[11px] text-zinc-400">
                        {HITAISHI_WARDROBE_LOOKS.find((l) => l.id === (character.wardrobeLook || 'original'))?.label || 'Original'}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {HITAISHI_WARDROBE_LOOKS.map((look) => {
                        const selected = (character.wardrobeLook || 'original') === look.id;
                        return (
                          <button
                            key={look.id}
                            type="button"
                            onClick={() => onUpdateCharacter({ wardrobeLook: look.id as HitaishiWardrobeLookId })}
                            className={`flex flex-col items-center gap-1.5 p-2 rounded-2xl border transition-all cursor-pointer ${
                              selected
                                ? 'bg-white/[0.12] border-white/50 shadow-sm'
                                : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.07]'
                            }`}
                          >
                            <span
                              className="w-7 h-7 rounded-full border border-white/25 flex items-center justify-center"
                              style={{ background: look.swatch }}
                            >
                              {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                            </span>
                            <span className="text-[10px] font-medium text-zinc-200 truncate max-w-full">
                              {look.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-3 border-t border-white/[0.08]">
                    <span className="text-xs font-semibold text-white block">Stage Aura</span>
                    <div className="flex flex-wrap gap-1.5">
                      {HITAISHI_WARDROBE_AURAS.map((aura) => {
                        const selected = (character.wardrobeAura || 'none') === aura.id;
                        return (
                          <button
                            key={aura.id}
                            type="button"
                            onClick={() => onUpdateCharacter({ wardrobeAura: aura.id as HitaishiWardrobeAuraId })}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                              selected
                                ? 'bg-white text-zinc-950 border-white font-semibold'
                                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.1] text-zinc-300'
                            }`}
                          >
                            {aura.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-3 pt-3 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Real-Time Gestures</span>
                      <span className="text-[11px] text-zinc-400">Works on 2.5D &amp; 3D</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {HITAISHI_MOTION_PRESETS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onTriggerGesture(m.id)}
                          className="min-h-[36px] px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.14] active:scale-95 border border-white/[0.1] text-xs font-medium text-zinc-100 inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                          title={m.hint}
                        >
                          <Play className="w-3 h-3 text-zinc-400" />
                          <span>{m.label}</span>
                        </button>
                      ))}
                    </div>

                    <div className="pt-2 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-zinc-400">Continuous Motion / VRMA</span>
                        <button
                          type="button"
                          onClick={() => vrmaUploadInputRef.current?.click()}
                          className="px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.14] text-[11px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Film className="w-3 h-3" />
                          <span>Load .VRMA</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                        {([
                          ['idle', 'Idle'],
                          ['wave', 'Wave'],
                          ['groove', 'Groove'],
                          ['think', 'Think'],
                        ] as Array<[HitaishiLoopMotionId, string]>).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => onUpdateCharacter({ loopMotion: id })}
                            className={`min-h-[30px] rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                              (character.loopMotion || 'idle') === id
                                ? 'bg-white text-zinc-950 font-semibold'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {vrmaClips.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {vrmaClips.map((clip) => {
                            const active = character.loopMotion === 'vrma' && character.activeVrmaName === clip.name;
                            return (
                              <div
                                key={clip.id}
                                className={`px-3 py-2 rounded-2xl border flex items-center justify-between gap-2 ${
                                  active ? 'bg-white/[0.12] border-white/40' : 'bg-white/[0.03] border-white/[0.08]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateCharacter({
                                      loopMotion: isVrm ? 'vrma' : 'groove',
                                      activeVrmaBlob: clip.blob,
                                      activeVrmaName: clip.name,
                                    })
                                  }
                                  className="flex-1 flex items-center gap-2 text-left min-w-0 cursor-pointer"
                                >
                                  <Film className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                                  <span className="text-xs font-medium text-white truncate">{clip.name}.vrma</span>
                                  {!isVrm && (
                                    <span className="text-[10px] text-zinc-400 shrink-0">(2.5D mapped)</span>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteVrmaClip(clip.id)}
                                  className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-rose-400 cursor-pointer"
                                  aria-label={`Delete ${clip.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {isKeshin2d && (
                    <div className="space-y-3 pt-3 border-t border-white/[0.08]">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Sliders className="w-3.5 h-3.5 text-zinc-400" />
                        <span>2.5D Live Mesh Rig</span>
                      </div>
                      {([
                        ['Motion Sway', `${Math.round(keshinCfg.swayIntensity * 100)}%`, 0.3, 1.6, 0.05, keshinCfg.swayIntensity, (v: number) => onUpdateCharacter({ keshinConfig: { ...keshinCfg, swayIntensity: v } })],
                        ['Edge Blend', `${Math.round(keshinCfg.edgeFeather * 100)}%`, 0, 1, 0.04, keshinCfg.edgeFeather, (v: number) => onUpdateCharacter({ keshinConfig: { ...keshinCfg, edgeFeather: v } })],
                        ['Mouth Rig Height', `${Math.round(keshinCfg.mouthLevel * 100)}%`, 0.3, 0.65, 0.01, keshinCfg.mouthLevel, (v: number) => onUpdateCharacter({ keshinConfig: { ...keshinCfg, mouthLevel: v } })],
                      ] as const).map(([label, display, min, max, step, val, onChg]) => (
                        <div key={label} className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-zinc-300 font-medium">{label}</span>
                            <span className="font-mono text-zinc-400 tabular-nums">{display}</span>
                          </div>
                          <input
                            type="range"
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={(e) => onChg(parseFloat(e.target.value))}
                            className="w-full h-1.5 rounded-full accent-white bg-white/12 cursor-pointer"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2.5 pt-3 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">Stage Backdrop</span>
                      <span className="text-[11px] text-zinc-400">
                        {HITAISHI_BACKGROUNDS.find((b) => b.id === backgroundId)?.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 gap-2.5">
                      {HITAISHI_BACKGROUNDS.map((bg) => (
                        <button
                          key={bg.id}
                          type="button"
                          onClick={() => onChangeBackground(bg.id)}
                          title={bg.label}
                          aria-label={bg.label}
                          style={{
                            background:
                              bg.type === 'transparent'
                                ? 'repeating-conic-gradient(#52525b 0% 25%, #27272a 0% 50%) 50% / 10px 10px'
                                : bg.swatch,
                          }}
                          className={`w-8 h-8 rounded-full border transition-transform cursor-pointer ${
                            backgroundId === bg.id
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0b0b10] scale-105 border-white'
                              : 'border-white/20 hover:scale-105'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'cast' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {([
                      ['all', 'All'],
                      ['custom', `My Cast (${customCharacters.length})`],
                      ['2.5d-half', '2.5D Upper'],
                      ['2.5d-full', 'Full Body'],
                      ['3d-studio', '3D'],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setCastFilter(id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer border ${
                          castFilter === id
                            ? 'bg-white text-zinc-950 border-white font-semibold'
                            : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.1] text-zinc-300'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {castFilter === 'custom' && customCharacters.length === 0 ? (
                    <div className="rounded-3xl bg-white/[0.03] border border-white/[0.08] p-5 text-center space-y-3">
                      <p className="text-xs font-medium text-white">No custom characters yet</p>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Generate a live 2.5D companion from a text prompt or upload any portrait image or VRM file.
                      </p>
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setActiveTab('create')}
                          className="px-4 py-2 rounded-full bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
                        >
                          Prompt to Character
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('upload')}
                          className="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-xs font-medium cursor-pointer"
                        >
                          Upload Image
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2.5">
                      {filteredCast.map(({ cat, rec }) => {
                        const selected = character.catalogId === cat.id;
                        return (
                          <div
                            key={cat.id}
                            className={`relative group flex flex-col items-center p-2.5 rounded-2xl border transition-all ${
                              selected
                                ? 'bg-white/[0.14] border-white/50 ring-1 ring-white/35'
                                : 'bg-white/[0.04] border-white/[0.08] hover:bg-white/[0.09]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelectCharacter(cat, rec);
                                onClose();
                              }}
                              className="w-full flex flex-col items-center cursor-pointer"
                            >
                              <div className="relative w-14 h-14 rounded-full overflow-hidden mb-1.5 border border-white/15 bg-black">
                                <img
                                  src={cat.avatarUrl}
                                  alt={cat.name}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                />
                                {selected && (
                                  <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                                    <Check className="w-4 h-4 text-white" />
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] font-semibold text-white truncate max-w-full">
                                {cat.name}
                              </span>
                              <span className="text-[10px] text-zinc-400 truncate max-w-full">
                                {rec ? (rec.format === 'vrm' ? 'VRM' : 'Custom 2.5D') : cat.fullBody ? 'Full 2.5D' : cat.format === '3d-procedural' ? '3D' : '2.5D'}
                              </span>
                            </button>
                            {rec && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  onDeleteCustomCharacter(rec.id);
                                }}
                                aria-label={`Delete ${rec.name}`}
                                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-500 text-zinc-300 hover:text-white inline-flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'create' && (
                <form onSubmit={handleGeneratePromptCharacter} className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label htmlFor="hitaishi-prompt-input" className="text-xs font-semibold text-white">
                        Describe Your Character
                      </label>
                      <span className="text-[11px] text-zinc-400">Live 2.5D Keshin Rig</span>
                    </div>
                    <textarea
                      id="hitaishi-prompt-input"
                      rows={3}
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      placeholder="e.g. Cozy cyberpunk cafe barista with silver wolf-cut hair, round glasses, warm neon hoodie, witty late-night vibe..."
                      className="w-full rounded-2xl bg-white/[0.05] border border-white/[0.12] px-3.5 py-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40 leading-relaxed resize-none"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {PROMPT_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setPromptText(preset.prompt);
                            setPromptName(preset.name);
                            setPromptStyle(preset.style);
                            setPromptGender(preset.gender);
                          }}
                          className="px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <label htmlFor="hitaishi-prompt-name" className="text-[11px] font-medium text-zinc-400">
                        Name (optional)
                      </label>
                      <input
                        id="hitaishi-prompt-name"
                        type="text"
                        maxLength={28}
                        value={promptName}
                        onChange={(e) => setPromptName(e.target.value)}
                        placeholder="Auto-named"
                        className="w-full h-9 px-3.5 rounded-full bg-white/[0.05] border border-white/[0.12] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="hitaishi-prompt-style" className="text-[11px] font-medium text-zinc-400">
                        Art Style
                      </label>
                      <select
                        id="hitaishi-prompt-style"
                        value={promptStyle}
                        onChange={(e) => setPromptStyle(e.target.value)}
                        className="w-full h-9 px-3.5 rounded-full bg-white/[0.05] border border-white/[0.12] text-xs text-white focus:outline-none focus:border-white/40 cursor-pointer"
                      >
                        {ART_STYLES.map((st) => (
                          <option key={st} value={st} className="bg-zinc-900 text-white">
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-zinc-400 block">Voice Tone</span>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                        {(['female', 'male'] as const).map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setPromptGender(g)}
                            className={`h-7 rounded-full text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                              promptGender === g ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-zinc-400 block">Framing</span>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                        {([['portrait', 'Portrait'], ['full', 'Full Body']] as const).map(([f, lbl]) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setPromptFraming(f)}
                            className={`h-7 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                              promptFraming === f ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {createError && (
                    <div className="px-3.5 py-2 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                      {createError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={creatingPrompt || promptText.trim().length < 3}
                    className="w-full h-11 rounded-full bg-white hover:bg-zinc-100 disabled:opacity-50 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                  >
                    {creatingPrompt ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{createStatusText || 'Creating Character...'}</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-4 h-4" />
                        <span>Generate Live 2.5D Character</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {activeTab === 'upload' && (
                <form onSubmit={handleConfirmUploadCharacter} className="space-y-4">
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files?.[0];
                      if (f) handlePickedUploadFile(f);
                    }}
                    onClick={() => imageUploadInputRef.current?.click()}
                    className="rounded-3xl border border-dashed border-white/20 hover:border-white/45 bg-white/[0.03] hover:bg-white/[0.06] p-5 flex flex-col items-center justify-center text-center gap-2.5 cursor-pointer transition-all"
                  >
                    {uploadPreviewUrl ? (
                      <div className="relative w-28 h-36 rounded-2xl overflow-hidden border border-white/20 shadow-lg bg-black">
                        <img src={uploadPreviewUrl} alt="Upload preview" className="w-full h-full object-cover" />
                      </div>
                    ) : uploadFile ? (
                      <div className="w-14 h-14 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                        <Layers className="w-6 h-6 text-white" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-white/[0.07] border border-white/15 flex items-center justify-center">
                        <Upload className="w-5 h-5 text-white" />
                      </div>
                    )}
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-white">
                        {uploadFile ? uploadFile.name : 'Upload Portrait Image, VRM, or VRMA'}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        PNG / JPG / WebP become live animated 2.5D rigs · .VRM &amp; .VRMA supported
                      </div>
                    </div>
                  </div>

                  {uploadFile && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1.5">
                          <label htmlFor="hitaishi-upload-name" className="text-[11px] font-medium text-zinc-400">
                            Character Name
                          </label>
                          <input
                            id="hitaishi-upload-name"
                            type="text"
                            maxLength={28}
                            value={uploadName}
                            onChange={(e) => setUploadName(e.target.value)}
                            placeholder="Character name"
                            className="w-full h-9 px-3.5 rounded-full bg-white/[0.05] border border-white/[0.12] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-medium text-zinc-400 block">Voice Tone</span>
                          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                            {(['female', 'male'] as const).map((g) => (
                              <button
                                key={g}
                                type="button"
                                onClick={() => setUploadGender(g)}
                                className={`h-7 rounded-full text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                                  uploadGender === g ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                                }`}
                              >
                                {g}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="hitaishi-upload-notes" className="text-[11px] font-medium text-zinc-400">
                          Personality &amp; Vibe (optional)
                        </label>
                        <input
                          id="hitaishi-upload-notes"
                          type="text"
                          value={uploadNotes}
                          onChange={(e) => setUploadNotes(e.target.value)}
                          placeholder="e.g. Playful best friend who loves gaming & midnight talks"
                          className="w-full h-9 px-3.5 rounded-full bg-white/[0.05] border border-white/[0.12] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                        />
                      </div>

                      {uploadKind === 'image' && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={uploadAutoAnalyze}
                          onClick={() => setUploadAutoAnalyze((v) => !v)}
                          className="w-full flex items-center justify-between gap-3 py-1 cursor-pointer"
                        >
                          <div className="text-left">
                            <div className="text-xs font-medium text-white">Auto-detect persona &amp; facial rig</div>
                            <div className="text-[11px] text-zinc-400">Analyze portrait for eye/mouth rig height, vibe, and colors</div>
                          </div>
                          <span className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${uploadAutoAnalyze ? 'bg-white' : 'bg-white/15'}`}>
                            <span className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${uploadAutoAnalyze ? 'translate-x-[18px] bg-zinc-950' : 'translate-x-1 bg-white/75'}`} />
                          </span>
                        </button>
                      )}

                      {uploadError && (
                        <div className="px-3.5 py-2 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                          {uploadError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={processingUpload}
                        className="w-full h-11 rounded-full bg-white hover:bg-zinc-100 disabled:opacity-50 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                      >
                        {processingUpload ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Rigging Live 2.5D Character...</span>
                          </>
                        ) : (
                          <>
                            <ImagePlus className="w-4 h-4" />
                            <span>Bring to Life on Stage</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {!uploadFile && uploadError && (
                    <div className="px-3.5 py-2 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                      {uploadError}
                    </div>
                  )}
                </form>
              )}
            </div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
};
