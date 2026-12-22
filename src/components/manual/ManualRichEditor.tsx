import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Heading2,
  Heading3,
  Pilcrow,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Quote,
  Link as LinkIcon,
  ImagePlus,
  RemoveFormatting,
  Loader2,
  Check,
  X,
  Table,
  Info,
} from 'lucide-react';
import { uploadManualImage } from '../../lib/manualUsuario';

interface ManualRichEditorProps {
  value: string;
  onChange: (html: string) => void;
  editorKey?: string;
}

export default function ManualRichEditor({
  value,
  onChange,
  editorKey = 'default',
}: ManualRichEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [uploadingImg, setUploadingImg] = useState(false);
  const [showLinkPopover, setShowLinkPopover] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [showImgUrlPopover, setShowImgUrlPopover] = useState(false);
  const [imgUrlInput, setImgUrlInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (editorRef.current) {
      if (editorRef.current.innerHTML !== (value || '')) {
        editorRef.current.innerHTML = value || '';
      }
    }
  }, [editorKey]);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const syncHtml = () => {
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  };

  const execCmd = (command: string, val?: string) => {
    restoreSelection();
    document.execCommand(command, false, val);
    saveSelection();
    syncHtml();
  };

  const insertHtmlAtCursor = (htmlSnippet: string) => {
    restoreSelection();
    if (document.queryCommandSupported && document.queryCommandSupported('insertHTML')) {
      document.execCommand('insertHTML', false, htmlSnippet);
    } else if (editorRef.current) {
      editorRef.current.innerHTML += htmlSnippet;
    }
    saveSelection();
    syncHtml();
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Solo se permiten imágenes (JPG, PNG, WebP, GIF).');
      return;
    }
    setErrorMsg(null);
    setUploadingImg(true);
    try {
      const url = await uploadManualImage(file, 1400);
      insertHtmlAtCursor(
        `<figure style="margin: 1rem 0;"><img src="${url}" alt="Captura del manual" style="max-width: 100%; height: auto; border-radius: 12px; display: block; margin: 0 auto; border: 1px solid #e2e8f0;" /><figcaption style="text-align: center; font-size: 12px; color: #64748b; margin-top: 6px;">Descripción de la imagen (opcional)</figcaption></figure><p><br/></p>`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al subir la imagen.');
    } finally {
      setUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmLink = () => {
    const clean = linkUrl.trim();
    if (!clean) {
      setShowLinkPopover(false);
      return;
    }
    const safeUrl = /^https?:\/\//i.test(clean) || clean.startsWith('/') ? clean : `https://${clean}`;
    execCmd('createLink', safeUrl);
    setLinkUrl('');
    setShowLinkPopover(false);
  };

  const handleConfirmImgUrl = () => {
    const clean = imgUrlInput.trim();
    if (!clean || /^javascript:/i.test(clean)) {
      setShowImgUrlPopover(false);
      return;
    }
    insertHtmlAtCursor(
      `<figure style="margin: 1rem 0;"><img src="${clean.replace(/"/g, '&quot;')}" alt="Imagen del manual" style="max-width: 100%; height: auto; border-radius: 12px; display: block; margin: 0 auto; border: 1px solid #e2e8f0;" /></figure><p><br/></p>`
    );
    setImgUrlInput('');
    setShowImgUrlPopover(false);
  };

  const handleInsertCallout = () => {
    insertHtmlAtCursor(
      `<blockquote><strong>Nota importante:</strong> Escribe aquí una recomendación, aviso o aclaración para el usuario.</blockquote><p><br/></p>`
    );
  };

  const handleInsertTable = () => {
    insertHtmlAtCursor(
      `<table><thead><tr><th>Paso / Elemento</th><th>Descripción</th></tr></thead><tbody><tr><td>1</td><td>Detalle del paso</td></tr><tr><td>2</td><td>Detalle del paso</td></tr></tbody></table><p><br/></p>`
    );
  };

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-2xs">
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', '<h2>')}
          title="Título de sección"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Heading2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', '<h3>')}
          title="Subtítulo"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Heading3 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', '<p>')}
          title="Párrafo normal"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Pilcrow className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('bold')}
          title="Negrita"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('italic')}
          title="Cursiva"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Italic className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('underline')}
          title="Subrayado"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Underline className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('insertUnorderedList')}
          title="Lista con viñetas"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <List className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('insertOrderedList')}
          title="Lista numerada"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <ListOrdered className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', '<blockquote>')}
          title="Nota o cita destacada"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Quote className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleInsertCallout}
          title="Insertar recuadro de nota importante"
          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 border border-transparent hover:border-amber-200 cursor-pointer"
        >
          <Info className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleInsertTable}
          title="Insertar tabla rápida de pasos"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <Table className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('justifyLeft')}
          title="Alinear izquierda"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <AlignLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('justifyCenter')}
          title="Centrar"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <AlignCenter className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('justifyRight')}
          title="Alinear derecha"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <AlignRight className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            setShowImgUrlPopover(false);
            setShowLinkPopover((v) => !v);
          }}
          title="Insertar enlace"
          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer"
        >
          <LinkIcon className="w-4 h-4" />
        </button>

        <label
          onMouseDown={() => saveSelection()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          title="Subir imagen e insertarla dentro del texto"
        >
          {uploadingImg ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImagePlus className="w-3.5 h-3.5" />
          )}
          <span>{uploadingImg ? 'Subiendo...' : 'Insertar Imagen'}</span>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            disabled={uploadingImg}
            className="hidden"
          />
        </label>

        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            setShowLinkPopover(false);
            setShowImgUrlPopover((v) => !v);
          }}
          className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer whitespace-nowrap shrink-0"
          title="Insertar imagen por URL"
        >
          Img URL
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('removeFormat')}
          title="Limpiar formato"
          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200 cursor-pointer ml-auto"
        >
          <RemoveFormatting className="w-4 h-4" />
        </button>
      </div>

      {showLinkPopover && (
        <div className="px-3 py-2 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-blue-900">Enlace URL:</span>
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://ejemplo.com"
            className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-white border border-blue-200 rounded-lg outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={handleConfirmLink}
            className="px-2.5 py-1 bg-blue-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Aplicar
          </button>
          <button
            type="button"
            onClick={() => setShowLinkPopover(false)}
            className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showImgUrlPopover && (
        <div className="px-3 py-2 bg-emerald-50/70 border-b border-emerald-200 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-emerald-900">URL de imagen:</span>
          <input
            type="url"
            value={imgUrlInput}
            onChange={(e) => setImgUrlInput(e.target.value)}
            placeholder="https://.../captura.png"
            className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-white border border-emerald-200 rounded-lg outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            onClick={handleConfirmImgUrl}
            className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Insertar
          </button>
          <button
            type="button"
            onClick={() => setShowImgUrlPopover(false)}
            className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="px-3 py-1.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-800 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={syncHtml}
        onBlur={() => {
          saveSelection();
          syncHtml();
        }}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        data-placeholder="Redacta los pasos de esta sección, inserta encabezados, listas, tablas, notas o sube capturas de pantalla..."
        className="min-h-[260px] max-h-[480px] overflow-y-auto p-4 text-sm text-slate-800 leading-relaxed outline-none
          empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400
          [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-4 [&_h2]:mb-2
          [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:mt-3 [&_h3]:mb-1.5
          [&_p]:mb-3
          [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3
          [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-3
          [&_li]:mb-1
          [&_a]:text-emerald-700 [&_a]:underline
          [&_blockquote]:border-l-4 [&_blockquote]:border-amber-400 [&_blockquote]:bg-amber-50/70 [&_blockquote]:px-3.5 [&_blockquote]:py-2.5 [&_blockquote]:rounded-r-xl [&_blockquote]:my-3 [&_blockquote]:text-slate-700
          [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-xs
          [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold
          [&_td]:border [&_td]:border-slate-200 [&_td]:px-2.5 [&_td]:py-1.5
          [&_img]:rounded-xl [&_img]:max-w-full [&_img]:h-auto [&_img]:my-2 [&_img]:mx-auto"
      />
    </div>
  );
}
