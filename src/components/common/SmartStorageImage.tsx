import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface SmartStorageImageProps {
  src?: string | null;
  fallbackSrc?: string | null;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
  onResolvedUrl?: (url: string | null) => void;
}

function normalizeCandidateUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;
  // Ignore stale blob: URLs saved in DB from previous browser sessions
  if (trimmed.startsWith('blob:') && !trimmed.startsWith(`blob:${window.location.origin}`)) {
    return null;
  }

  // Normalize Google Drive share links if present
  const driveFileMatch = /drive\.google\.com\/file\/d\/([^/?#]+)/i.exec(trimmed);
  if (driveFileMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}=w800`;
  }
  const driveOpenMatch = /drive\.google\.com\/(?:open|uc)\?[^#]*id=([^&#]+)/i.exec(trimmed);
  if (driveOpenMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveOpenMatch[1]}=w800`;
  }

  // Bare storage filename inside 'socorristas' bucket
  if (
    !trimmed.startsWith('http://') &&
    !trimmed.startsWith('https://') &&
    !trimmed.startsWith('data:') &&
    !trimmed.startsWith('blob:') &&
    !trimmed.startsWith('/')
  ) {
    const cleanPath = trimmed.replace(/^socorristas\//, '');
    const { data } = supabase.storage.from('socorristas').getPublicUrl(cleanPath);
    return data?.publicUrl || trimmed;
  }

  return trimmed;
}

function parseSupabaseStorageUrl(url: string): { bucket: string; objectPath: string } | null {
  const match = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i.exec(url);
  if (!match) return null;
  try {
    return {
      bucket: decodeURIComponent(match[1]),
      objectPath: decodeURIComponent(match[2]),
    };
  } catch {
    return {
      bucket: match[1],
      objectPath: match[2],
    };
  }
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve(typeof reader.result === 'string' && reader.result.startsWith('data:') ? reader.result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

async function fetchUrlAsDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob || blob.size < 120) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

export async function resolveStorageImageToDataUrl(rawUrl?: string | null): Promise<string | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;

  if (trimmed.startsWith('blob:')) {
    try {
      const res = await fetch(trimmed);
      if (res.ok) {
        const blob = await res.blob();
        if (blob && blob.size > 120) {
          const dataUrl = await blobToDataUrl(blob);
          if (dataUrl) return dataUrl;
        }
      }
    } catch {}
  }

  const normalized = normalizeCandidateUrl(trimmed);
  if (!normalized) return null;
  if (normalized.startsWith('data:image/')) return normalized;

  const parsed = parseSupabaseStorageUrl(normalized);
  if (parsed) {
    try {
      const { data: blobData } = await supabase.storage
        .from(parsed.bucket)
        .download(parsed.objectPath);
      if (blobData && blobData.size > 120) {
        const dataUrl = await blobToDataUrl(blobData);
        if (dataUrl) return dataUrl;
      }
    } catch {}

    try {
      const { data: signedData } = await supabase.storage
        .from(parsed.bucket)
        .createSignedUrl(parsed.objectPath, 3600);
      if (signedData?.signedUrl) {
        const fromSigned = await fetchUrlAsDataUrl(signedData.signedUrl);
        if (fromSigned) return fromSigned;
      }
    } catch {}
  }

  const direct = await fetchUrlAsDataUrl(normalized);
  if (direct) return direct;

  // Last-resort canvas render for CORS-enabled public hosts
  try {
    return await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        try {
          if (!img.naturalWidth || !img.naturalHeight) {
            resolve(null);
            return;
          }
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/jpeg', 0.92));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = normalized;
    });
  } catch {
    return null;
  }
}

export default function SmartStorageImage({
  src,
  fallbackSrc,
  alt = '',
  className = '',
  fallback = null,
  onResolvedUrl,
}: SmartStorageImageProps) {
  const candidates = React.useMemo(() => {
    const list: string[] = [];
    const primary = normalizeCandidateUrl(src);
    const secondary = normalizeCandidateUrl(fallbackSrc);
    if (primary) list.push(primary);
    if (secondary && secondary !== primary) list.push(secondary);
    return list;
  }, [src, fallbackSrc]);

  const [candidateIdx, setCandidateIdx] = useState(0);
  const [activeUrl, setActiveUrl] = useState<string | null>(() => candidates[0] || null);
  const [triedSignedForIdx, setTriedSignedForIdx] = useState<number>(-1);
  const [failedAll, setFailedAll] = useState(candidates.length === 0);

  useEffect(() => {
    if (candidates.length === 0) {
      setCandidateIdx(0);
      setActiveUrl(null);
      setTriedSignedForIdx(-1);
      setFailedAll(true);
      onResolvedUrl?.(null);
    } else {
      setCandidateIdx(0);
      setActiveUrl(candidates[0]);
      setTriedSignedForIdx(-1);
      setFailedAll(false);
    }
  }, [candidates.join('||')]);

  useEffect(() => {
    let revokedUrl: string | null = null;
    return () => {
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, []);

  const advanceToNextOrFail = (idx: number) => {
    if (idx + 1 < candidates.length) {
      const nextIdx = idx + 1;
      setCandidateIdx(nextIdx);
      setActiveUrl(candidates[nextIdx]);
    } else {
      setActiveUrl(null);
      setFailedAll(true);
      onResolvedUrl?.(null);
    }
  };

  const handleImageError = async () => {
    const baseCandidate = candidates[candidateIdx];
    if (baseCandidate && triedSignedForIdx !== candidateIdx) {
      setTriedSignedForIdx(candidateIdx);
      const parsed = parseSupabaseStorageUrl(baseCandidate);
      if (parsed) {
        try {
          const { data: signedData } = await supabase.storage
            .from(parsed.bucket)
            .createSignedUrl(parsed.objectPath, 3600);
          if (signedData?.signedUrl && signedData.signedUrl !== activeUrl) {
            setActiveUrl(signedData.signedUrl);
            return;
          }
        } catch {}

        try {
          const { data: blobData } = await supabase.storage
            .from(parsed.bucket)
            .download(parsed.objectPath);
          // Reject corrupt tiny blobs (< 120 bytes, e.g. accidental "blob:..." string uploads)
          if (blobData && blobData.size > 120) {
            const objUrl = URL.createObjectURL(blobData);
            setActiveUrl(objUrl);
            return;
          }
        } catch {}
      }
    }

    advanceToNextOrFail(candidateIdx);
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) {
      handleImageError();
      return;
    }
    onResolvedUrl?.(activeUrl);
  };

  if (failedAll || !activeUrl) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={activeUrl}
      data-storage-src={candidates[candidateIdx] || src || ''}
      alt={alt}
      referrerPolicy="no-referrer"
      onLoad={handleImageLoad}
      onError={handleImageError}
      className={className}
    />
  );
}
