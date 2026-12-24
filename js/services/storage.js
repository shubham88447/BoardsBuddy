/**
 * BoardsBuddy - Storage Service
 * Handles file validation (MIME + magic-byte signature verification),
 * separation between public (public-materials, chapter-thumbnails) and
 * private (study-materials) Supabase Storage buckets, authenticated downloads,
 * and short-lived signed URLs for restricted materials.
 */

const StorageService = (function () {
  const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
  const MAX_THUMBNAIL_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
  const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
  const MAX_VIDEO_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB cap for Supabase video-assets to protect free-tier storage/egress
  const ALLOWED_PDF_MIME_TYPES = ['application/pdf'];
  const ALLOWED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'];
  const PRIVATE_SIGNED_URL_TTL_SECONDS = 300; // 5 minutes
  const demoBlobRegistry = new Map();

  function getBridge() {
    return window.BoardsBuddyClient;
  }

  function getConfig() {
    return (getBridge()?.getConfig?.() || window.BOARDSBUDDY_CONFIG || {});
  }

  function getBuckets() {
    const b = getConfig().STORAGE_BUCKETS || {};
    return {
      PUBLIC_MATERIALS: b.PUBLIC_MATERIALS || 'public-materials',
      MATERIALS: b.MATERIALS || 'study-materials',
      THUMBNAILS: b.THUMBNAILS || 'chapter-thumbnails',
      AVATARS: b.AVATARS || 'avatars',
      VIDEOS: b.VIDEOS || 'video-assets'
    };
  }

  /**
   * Maps a resource type to its target bucket.
   * Textbooks live in public-materials; login-protected materials live in private study-materials.
   */
  function getBucketForResourceType(type) {
    const buckets = getBuckets();
    const normalized = String(type || '').toLowerCase().trim();
    if (normalized === 'textbook') {
      return buckets.PUBLIC_MATERIALS;
    }
    return buckets.MATERIALS;
  }

  function isPublicBucket(bucketName) {
    const buckets = getBuckets();
    return (
      bucketName === buckets.PUBLIC_MATERIALS ||
      bucketName === buckets.THUMBNAILS ||
      bucketName === buckets.AVATARS
    );
  }

  function isImageBucket(bucketName) {
    const buckets = getBuckets();
    return bucketName === buckets.THUMBNAILS || bucketName === buckets.AVATARS;
  }

  function isVideoBucket(bucketName) {
    const buckets = getBuckets();
    return bucketName === buckets.VIDEOS;
  }

  function safeHttpUrl(rawUrl) {
    if (window.UI && typeof window.UI.safeHttpUrl === 'function') {
      return window.UI.safeHttpUrl(rawUrl);
    }
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    try {
      const parsed = new URL(rawUrl.trim(), typeof window !== 'undefined' ? window.location.origin : 'https://boardsbuddy.vercel.app');
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
      return '';
    } catch {
      return '';
    }
  }

  /**
   * Synchronous metadata validation for size, MIME type, and safe filename.
   */
  function validateFile(file, options = {}) {
    if (!file) {
      throw new Error('No file selected.');
    }

    const buckets = getBuckets();
    const imageBucket = isImageBucket(options.bucketName);
    const videoBucket = isVideoBucket(options.bucketName);
    const defaultImageLimit = options.bucketName === buckets.AVATARS ? MAX_AVATAR_SIZE_BYTES : MAX_THUMBNAIL_SIZE_BYTES;
    const maxBytes = options.maxBytes || (imageBucket ? defaultImageLimit : (videoBucket ? MAX_VIDEO_SIZE_BYTES : MAX_FILE_SIZE_BYTES));
    const allowedMimeTypes = options.allowedMimeTypes || (imageBucket ? ALLOWED_IMAGE_MIME_TYPES : (videoBucket ? ALLOWED_VIDEO_MIME_TYPES : ALLOWED_PDF_MIME_TYPES));

    if (typeof file.size !== 'number' || file.size <= 0) {
      throw new Error('Selected file is empty or corrupted.');
    }

    if (file.size > maxBytes) {
      const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      throw new Error(`File size (${sizeMb} MB) exceeds the maximum allowed limit of ${maxMb} MB.`);
    }

    const fileName = String(file.name || '').toLowerCase();
    const fileType = String(file.type || '').toLowerCase();

    if (imageBucket) {
      const validImageExt = /\.(png|jpe?g|webp)$/i.test(fileName);
      if (!allowedMimeTypes.includes(fileType) && !validImageExt) {
        throw new Error('Only PNG, JPEG, and WEBP image files are permitted.');
      }
    } else if (videoBucket) {
      const validVideoExt = /\.(mp4|m4v|webm)$/i.test(fileName);
      if (!allowedMimeTypes.includes(fileType) && !validVideoExt) {
        throw new Error('Only compressed MP4 (.mp4) or WebM (.webm) video files are permitted.');
      }
    } else {
      const validPdfExt = fileName.endsWith('.pdf');
      if (!allowedMimeTypes.includes(fileType) && !validPdfExt) {
        throw new Error('Only PDF (.pdf) documents are allowed.');
      }
    }

    return true;
  }

  /**
   * Async magic-byte signature validation to block spoofed extensions/MIME types.
   */
  async function validateFileSignature(file, options = {}) {
    validateFile(file, options);

    if (typeof file.slice !== 'function') {
      throw new Error('Browser file slicing API is unavailable to verify file signature.');
    }

    const slice = file.slice(0, 16);
    if (!slice || typeof slice.arrayBuffer !== 'function') {
      throw new Error('Unable to read file header bytes for verification.');
    }

    const buffer = await slice.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 4) {
      throw new Error('File header is too short or corrupted.');
    }

    // Reject obvious HTML/executable polyglot headers upfront
    const ascii = Array.from(bytes).map(b => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ' ')).join('').toLowerCase();
    if (ascii.includes('<html') || ascii.includes('<scri') || ascii.includes('<!doc') || (bytes[0] === 0x4d && bytes[1] === 0x5a)) {
      throw new Error('Security check failed: executable or HTML payload rejected.');
    }

    const imageBucket = isImageBucket(options.bucketName);
    const videoBucket = isVideoBucket(options.bucketName);

    if (imageBucket) {
      const isPng = bytes.length >= 8 &&
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isWebp = bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

      if (!isPng && !isJpeg && !isWebp) {
        throw new Error('Invalid image file signature. Only authentic PNG, JPEG, or WEBP files are allowed.');
      }
      return isPng ? 'image/png' : (isJpeg ? 'image/jpeg' : 'image/webp');
    }

    if (videoBucket) {
      const isMp4 = bytes.length >= 8 &&
        bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70; // 'ftyp'
      const isWebm = bytes.length >= 4 &&
        bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3; // EBML
      if (!isMp4 && !isWebm) {
        throw new Error('Invalid video file signature. Only authentic MP4 or WebM video files are allowed.');
      }
      return isMp4 ? 'video/mp4' : 'video/webm';
    }

    // Check PDF magic bytes (%PDF-) allowing at most tiny leading UTF-8 BOM (EF BB BF)
    const startsAtZero = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
    const startsAfterBom = bytes.length >= 8 &&
      bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf &&
      bytes[3] === 0x25 && bytes[4] === 0x50 && bytes[5] === 0x44 && bytes[6] === 0x46 && bytes[7] === 0x2d;

    if (!startsAtZero && !startsAfterBom) {
      throw new Error('Invalid PDF file signature. The uploaded file does not start with a valid %PDF- header.');
    }

    return 'application/pdf';
  }

  function generateRandomToken() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(6);
      crypto.getRandomValues(arr);
      return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    }
    return Math.random().toString(36).slice(2, 10);
  }

  /**
   * Upload a validated file to Supabase Storage using unique paths and upsert: false.
   * For public buckets (public-materials, chapter-thumbnails), returns full publicUrl.
   * For private buckets (study-materials), NEVER stores or generates permanent public URLs;
   * stores normalized "bucket/path" reference instead.
   */
  async function uploadFile(file, bucketName = null, folder = 'uploads') {
    const b = getBridge();
    const buckets = getBuckets();
    const targetBucket = bucketName || buckets.MATERIALS;

    validateFile(file, { bucketName: targetBucket });

    const cleanFolder = String(folder || 'uploads')
      .replace(/\\/g, '/')
      .replace(/\.\./g, '')
      .replace(/[^a-zA-Z0-9/_-]/g, '')
      .replace(/^\/+|\/+$/g, '') || 'uploads';

    const cleanFileName = String(file.name || 'document.pdf')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '');

    const uniqueName = `${Date.now()}_${generateRandomToken()}_${cleanFileName}`;
    const filePath = cleanFolder ? `${cleanFolder}/${uniqueName}` : uniqueName;

    if (b && b.isLive()) {
      // Enforce admin verification before uploading
      if (window.AuthService && typeof window.AuthService.checkIsAdmin === 'function') {
        const isAdmin = await window.AuthService.checkIsAdmin();
        if (!isAdmin) {
          throw new Error('Administrator privileges are required to upload study materials.');
        }
      }

      const verifiedMimeType = await validateFileSignature(file, { bucketName: targetBucket });

      const { data, error } = await b.client.storage
        .from(targetBucket)
        .upload(filePath, file, {
          cacheControl: isPublicBucket(targetBucket) ? '3600' : '60',
          upsert: false,
          contentType: verifiedMimeType
        });

      if (error) {
        console.error('Supabase Storage Upload Error:', error);
        throw new Error(`Storage upload failed: ${error.message || 'Check bucket permissions'}`);
      }

      const storedPath = data.path;
      const storageRef = `${targetBucket}/${storedPath}`;
      const isPub = isPublicBucket(targetBucket);

      if (isPub) {
        const { data: urlData } = b.client.storage
          .from(targetBucket)
          .getPublicUrl(storedPath);
        return {
          bucket: targetBucket,
          path: storedPath,
          storageRef,
          publicUrl: urlData.publicUrl,
          fullUrl: urlData.publicUrl,
          isPublic: true,
          fileSize: file.size,
          fileName: file.name
        };
      }

      // Private bucket: never generate or persist permanent /object/public/ URLs
      return {
        bucket: targetBucket,
        path: storedPath,
        storageRef,
        publicUrl: null,
        fullUrl: storageRef,
        isPublic: false,
        fileSize: file.size,
        fileName: file.name
      };
    }

    // In local dev demo mode only, generate an ephemeral object URL
    if (!b || typeof b.isDemoAllowed !== 'function' || !b.isDemoAllowed()) {
      throw new Error('Storage service unavailable: live connection is required to upload files.');
    }

    await validateFileSignature(file, { bucketName: targetBucket });
    const storageRef = `${targetBucket}/${filePath}`;
    const demoBlobUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : '';
    if (demoBlobUrl) {
      demoBlobRegistry.set(storageRef, demoBlobUrl);
    }
    return {
      bucket: targetBucket,
      path: filePath,
      storageRef,
      publicUrl: demoBlobUrl || null,
      fullUrl: isPublicBucket(targetBucket) ? (demoBlobUrl || storageRef) : storageRef,
      isPublic: isPublicBucket(targetBucket),
      fileSize: file.size,
      fileName: file.name,
      isLocalDemo: true
    };
  }

  /**
   * Parses a storage reference from either:
   * - a resource object ({ storage_bucket, storage_path, file_url })
   * - a relative bucket reference ("study-materials/notes/123.pdf", "public-materials/textbooks/abc.pdf")
   * - a full Supabase Storage URL ("https://<ref>.supabase.co/storage/v1/object/public|authenticated|sign/<bucket>/<path>")
   */
  function parseStoragePath(inputOrResource) {
    if (!inputOrResource) return null;

    if (typeof inputOrResource === 'object') {
      if (inputOrResource.video_storage_bucket && inputOrResource.video_storage_path) {
        return {
          bucket: String(inputOrResource.video_storage_bucket).trim(),
          path: String(inputOrResource.video_storage_path).replace(/^\/+/, '')
        };
      }
      if (inputOrResource.storage_bucket && inputOrResource.storage_path) {
        return {
          bucket: String(inputOrResource.storage_bucket).trim(),
          path: String(inputOrResource.storage_path).replace(/^\/+/, '')
        };
      }
      const refUrl = inputOrResource.file_url || inputOrResource.video_url;
      if (!refUrl) return null;
      return parseStoragePath(refUrl);
    }

    if (typeof inputOrResource !== 'string') return null;
    const raw = inputOrResource.trim();
    if (!raw) return null;

    const buckets = getBuckets();
    const knownBuckets = [buckets.PUBLIC_MATERIALS, buckets.MATERIALS, buckets.THUMBNAILS, buckets.AVATARS, buckets.VIDEOS];

    // Check relative "bucket/path" format (used for private study-materials)
    const relMatch = raw.match(/^([a-z0-9_-]+)\/(.+)$/i);
    if (relMatch && knownBuckets.includes(relMatch[1]) && !raw.includes('://')) {
      return {
        bucket: relMatch[1],
        path: decodeURIComponent(relMatch[2]).replace(/^\/+/, '')
      };
    }

    // Check Supabase Storage full HTTPS URLs
    const match = raw.match(/\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/([^?#]+)/i);
    if (match) {
      return {
        bucket: match[1],
        path: decodeURIComponent(match[2]).replace(/^\/+/, '')
      };
    }

    return null;
  }

  function isSupabaseStorageUrl(inputOrResource) {
    return parseStoragePath(inputOrResource) !== null;
  }

  function isExternalUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (isSupabaseStorageUrl(url)) return false;
    const safe = safeHttpUrl(url);
    return Boolean(safe) && !url.includes('.supabase.co/storage/v1/object/');
  }

  async function requireAuthenticatedSession() {
    const b = getBridge();
    if (!b || !b.isLive()) {
      const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
      if (!user) {
        throw new Error('Authentication required to access protected study materials.');
      }
      return user;
    }

    const { data, error } = await b.client.auth.getSession();
    if (error || !data?.session?.user) {
      throw new Error('Authentication required to access protected study materials.');
    }
    return data.session.user;
  }

  /**
   * Generates a short-lived signed URL for private files.
   */
  async function getSignedUrl(bucketName, path, expiresIn = PRIVATE_SIGNED_URL_TTL_SECONDS, downloadFileName = null) {
    const b = getBridge();
    if (!b || !b.isLive()) {
      throw new Error('Cannot generate signed URL without an active Supabase connection.');
    }

    if (!isPublicBucket(bucketName)) {
      await requireAuthenticatedSession();
    }

    const options = downloadFileName ? { download: downloadFileName } : undefined;
    const { data, error } = await b.client.storage
      .from(bucketName)
      .createSignedUrl(path, expiresIn, options);

    if (error) {
      console.error('Signed URL error:', error);
      throw new Error('Could not authorize access to the requested PDF file.');
    }
    return data.signedUrl;
  }

  /**
   * Resolves a PDF source safely for PDF.js rendering.
   * Accepts a resource object or storage ref/URL string.
   * Private resources require an active session and are fetched via authenticated
   * .download() or short-lived signed URLs (never permanent public URLs).
   */
  async function getPdfSource(resourceOrUrl) {
    const b = getBridge();
    const buckets = getBuckets();
    const resourceObj = typeof resourceOrUrl === 'object' && resourceOrUrl !== null ? resourceOrUrl : null;
    const rawUrl = resourceObj ? (resourceObj.file_url || resourceObj.external_url) : resourceOrUrl;
    const parsed = parseStoragePath(resourceOrUrl);

    if (parsed) {
      const isLegacyTextbookPath =
        parsed.bucket === buckets.MATERIALS &&
        parsed.path.startsWith('textbooks/') &&
        (!resourceObj?.type || resourceObj.type === 'textbook');

      const isPublicAccessAllowed =
        isPublicBucket(parsed.bucket) ||
        isLegacyTextbookPath ||
        resourceObj?.type === 'textbook';

      if (b && b.isLive()) {
        if (!isPublicAccessAllowed) {
          // Enforce authenticated user session before downloading/signing private PDFs
          await requireAuthenticatedSession();
        }

        // First try direct authenticated/authorized blob download (avoids URL exposure)
        try {
          const { data: blob, error: dlErr } = await b.client.storage
            .from(parsed.bucket)
            .download(parsed.path);

          if (!dlErr && blob) {
            const arrayBuffer = await blob.arrayBuffer();
            return { type: 'data', data: arrayBuffer };
          }
        } catch (err) {
          console.warn('Direct storage.download() fallback to authorized URL:', err);
        }

        if (isPublicBucket(parsed.bucket) || isLegacyTextbookPath) {
          const { data: pubData } = b.client.storage
            .from(parsed.bucket)
            .getPublicUrl(parsed.path);
          if (pubData?.publicUrl) {
            return { type: 'url', url: pubData.publicUrl };
          }
        }

        // Private bucket fallback: short-lived signed URL ONLY (never getPublicUrl)
        const signedUrl = await getSignedUrl(parsed.bucket, parsed.path, PRIVATE_SIGNED_URL_TTL_SECONDS);
        return { type: 'signed_url', url: signedUrl };
      }

      // Non-live fallback
      if (!b || typeof b.isDemoAllowed !== 'function' || !b.isDemoAllowed()) {
        throw new Error('Storage service unavailable in offline mode.');
      }
      if (!isPublicAccessAllowed) {
        await requireAuthenticatedSession();
      }
      const safeDemoUrl = safeHttpUrl(rawUrl);
      if (safeDemoUrl) return { type: 'url', url: safeDemoUrl };
      throw new Error('Sample PDF blob is only persisted during live Supabase uploads.');
    }

    // External URL handling: validate protocol upfront
    const safeExt = safeHttpUrl(rawUrl);
    if (!safeExt) {
      throw new Error('Invalid or unsafe PDF resource URL.');
    }
    return { type: 'external', url: safeExt };
  }

  /**
   * Triggers a safe download for a study resource PDF.
   * Enforces allow_download, login requirement for private types, and short-lived authorized access.
   */
  async function downloadResourcePdf(resource) {
    if (!resource) {
      throw new Error('Resource record is missing.');
    }
    if (resource.allow_download === false) {
      throw new Error('Downloads are disabled for this resource.');
    }

    const effectiveType = String(resource.type || '').toLowerCase().trim();
    const isPublicResource = effectiveType === 'textbook';

    if (!isPublicResource) {
      if (window.AuthService && typeof window.AuthService.getCurrentUser === 'function') {
        const user = await window.AuthService.getCurrentUser();
        if (!user) {
          if (typeof window.AuthService.requireUserAuth === 'function') {
            window.AuthService.requireUserAuth('Please log in or create an account to download protected study materials.');
          }
          return false;
        }
      } else {
        await requireAuthenticatedSession();
      }
    }

    const safeFileName = `${String(resource.title || 'study-material').replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || 'study-material'}.pdf`;
    const parsed = parseStoragePath(resource);
    const b = getBridge();

    if (parsed && b && b.isLive()) {
      try {
        const { data: blob, error } = await b.client.storage
          .from(parsed.bucket)
          .download(parsed.path);

        if (!error && blob && typeof document !== 'undefined' && typeof URL !== 'undefined') {
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = safeFileName;
          link.rel = 'noopener noreferrer';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
          return true;
        }
      } catch (dlErr) {
        console.warn('Blob download fallback:', dlErr);
      }

      if (isPublicBucket(parsed.bucket)) {
        const { data: pubData } = b.client.storage.from(parsed.bucket).getPublicUrl(parsed.path);
        if (pubData?.publicUrl) {
          window.open(pubData.publicUrl, '_blank', 'noopener,noreferrer');
          return true;
        }
      }

      const signedUrl = await getSignedUrl(parsed.bucket, parsed.path, 120, safeFileName);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
      return true;
    }

    const externalTarget = safeHttpUrl(resource.file_url || resource.external_url);
    if (!externalTarget) {
      throw new Error('This resource does not have a valid downloadable PDF URL.');
    }

    window.open(externalTarget, '_blank', 'noopener,noreferrer');
    return true;
  }

  /**
   * Uploads a PDF and saves its bucket/path metadata + URL to a resource row.
   */
  async function uploadAndSaveResource(file, resourceId, bucketName = null, folder = 'textbooks') {
    let targetBucket = bucketName;
    if (!targetBucket && window.DbService && typeof window.DbService.getResourceById === 'function' && resourceId) {
      try {
        const res = await window.DbService.getResourceById(resourceId);
        if (res?.type) targetBucket = getBucketForResourceType(res.type);
      } catch {
        // Ignore lookup error and fallback below
      }
    }
    if (!targetBucket) {
      targetBucket = folder === 'textbooks' ? getBuckets().PUBLIC_MATERIALS : getBuckets().MATERIALS;
    }

    const uploaded = await uploadFile(file, targetBucket, folder);
    if (window.DbService && resourceId) {
      await window.DbService.saveResource({
        id: resourceId,
        file_url: uploaded.fullUrl,
        storage_bucket: uploaded.bucket,
        storage_path: uploaded.path
      });
    }
    return uploaded;
  }

  /**
   * Square-crop and resize a validated profile image client-side so avatars upload fast.
   */
  async function compressAvatarImage(file, verifiedMimeType, maxDimension = 320) {
    const extMap = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    const fallbackExt = extMap[verifiedMimeType] || 'jpg';

    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Image === 'undefined') {
      return { payload: file, mimeType: verifiedMimeType, ext: fallbackExt };
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not decode selected image.'));
        image.src = objectUrl;
      });

      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) {
        return { payload: file, mimeType: verifiedMimeType, ext: fallbackExt };
      }

      const cropSide = Math.min(srcW, srcH);
      const sx = Math.floor((srcW - cropSide) / 2);
      const sy = Math.floor((srcH - cropSide) / 2);
      const targetSide = Math.min(maxDimension, cropSide);

      const canvas = document.createElement('canvas');
      canvas.width = targetSide;
      canvas.height = targetSide;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { payload: file, mimeType: verifiedMimeType, ext: fallbackExt };
      }
      ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, targetSide, targetSide);

      const encode = (mime, quality) =>
        new Promise((resolve) => {
          canvas.toBlob((blob) => resolve(blob), mime, quality);
        });

      let blob = await encode('image/webp', 0.86);
      let outMime = 'image/webp';
      let outExt = 'webp';

      if (!blob || blob.type !== 'image/webp') {
        blob = await encode('image/jpeg', 0.88);
        outMime = 'image/jpeg';
        outExt = 'jpg';
      }

      if (!blob || blob.size <= 0) {
        return { payload: file, mimeType: verifiedMimeType, ext: fallbackExt };
      }

      return { payload: blob, mimeType: outMime, ext: outExt };
    } catch {
      return { payload: file, mimeType: verifiedMimeType, ext: fallbackExt };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  /**
   * Upload a student's own profile photo to the `avatars` bucket (folder-scoped by user ID).
   */
  async function uploadStudentAvatar(file) {
    const b = getBridge();
    const buckets = getBuckets();
    const targetBucket = buckets.AVATARS;

    const currentUser = window.AuthService && typeof window.AuthService.getCurrentUser === 'function'
      ? await window.AuthService.getCurrentUser()
      : null;
    if (!currentUser || !currentUser.id) {
      throw new Error('Please sign in to upload a profile photo.');
    }

    const verifiedMimeType = await validateFileSignature(file, {
      bucketName: targetBucket,
      maxBytes: MAX_AVATAR_SIZE_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES
    });

    const processed = await compressAvatarImage(file, verifiedMimeType, 320);
    if (processed.payload.size > MAX_AVATAR_SIZE_BYTES) {
      throw new Error('Processed profile photo still exceeds the 2 MB limit.');
    }

    const safeUserId = String(currentUser.id).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeUserId) {
      throw new Error('Invalid user account identifier.');
    }
    const filePath = `${safeUserId}/avatar.${processed.ext}`;

    if (b && b.isLive()) {
      const { data, error } = await b.client.storage
        .from(targetBucket)
        .upload(filePath, processed.payload, {
          cacheControl: '3600',
          upsert: true,
          contentType: processed.mimeType
        });

      if (error) {
        const msg = String(error.message || '');
        if (/bucket.*not found|not_found/i.test(msg)) {
          throw new Error('Profile photo storage is not enabled yet. Please ask the administrator to run the student avatars SQL migration in Supabase.');
        }
        throw new Error(`Avatar upload failed: ${msg || 'Check permissions'}`);
      }

      const storedPath = data?.path || filePath;
      const { data: urlData } = b.client.storage.from(targetBucket).getPublicUrl(storedPath);
      const cacheBustedUrl = `${urlData.publicUrl}?v=${Date.now()}`;

      return {
        bucket: targetBucket,
        path: storedPath,
        storageRef: `${targetBucket}/${storedPath}`,
        publicUrl: cacheBustedUrl
      };
    }

    if (!b || typeof b.isDemoAllowed !== 'function' || !b.isDemoAllowed()) {
      throw new Error('Storage service unavailable: live connection is required to upload profile photos.');
    }

    const demoBlobUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(processed.payload)
      : '';
    return {
      bucket: targetBucket,
      path: filePath,
      storageRef: `${targetBucket}/${filePath}`,
      publicUrl: demoBlobUrl,
      isLocalDemo: true
    };
  }

  async function getVideoSource(lesson) {
    if (!lesson) throw new Error('No video lesson specified.');
    const storageLoc = parseStoragePath(lesson);
    const b = getBridge();
    const rawUrl = String(lesson.video_url || '').trim();

    if (storageLoc) {
      if (b && b.isLive()) {
        const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
        if (!user) {
          throw new Error('Authentication required to play protected video lessons.');
        }
        const signed = await getSignedUrl(storageLoc.bucket, storageLoc.path, 900);
        return {
          type: lesson.stream_type || (storageLoc.path.endsWith('.webm') ? 'webm' : 'mp4'),
          url: signed,
          isStorage: true
        };
      }
      const demoKey = `${storageLoc.bucket}/${storageLoc.path}`;
      if (b && typeof b.isDemoAllowed === 'function' && b.isDemoAllowed() && demoBlobRegistry.has(demoKey)) {
        return {
          type: lesson.stream_type || (storageLoc.path.endsWith('.webm') ? 'webm' : 'mp4'),
          url: demoBlobRegistry.get(demoKey),
          isStorage: true,
          isLocalDemo: true
        };
      }
      throw new Error('Demo mode does not stream external Supabase binary assets; render & attach a clip or paste an HTTPS URL.');
    }

    const safe = safeHttpUrl(rawUrl);
    if (!safe) {
      throw new Error('No valid video URL is attached to this lesson.');
    }
    const lower = safe.split('?')[0].toLowerCase();
    const detectedType = (lesson.stream_type === 'hls' || lower.endsWith('.m3u8'))
      ? 'hls'
      : (lesson.stream_type === 'webm' || lower.endsWith('.webm') ? 'webm' : 'mp4');

    return {
      type: detectedType,
      url: safe,
      isStorage: false
    };
  }

  /**
   * Delete file from storage.
   */
  async function deleteFile(bucketName, path) {
    const b = getBridge();
    if (b && b.isLive()) {
      const { error } = await b.client.storage.from(bucketName).remove([path]);
      if (error) throw error;
      return true;
    }
    if (!b || typeof b.isDemoAllowed !== 'function' || !b.isDemoAllowed()) {
      throw new Error('Storage service unavailable.');
    }
    return true;
  }

  return {
    validateFile,
    validateFileSignature,
    getBucketForResourceType,
    isPublicBucket,
    isSupabaseStorageUrl,
    isExternalUrl,
    parseStoragePath,
    getPdfSource,
    getVideoSource,
    downloadResourcePdf,
    uploadFile,
    uploadStudentAvatar,
    uploadAndSaveResource,
    getSignedUrl,
    deleteFile
  };
})();

window.StorageService = StorageService;
