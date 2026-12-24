<?php
/**
 * Cruz Verde Salvadoreña - Proxy Seguro de Estadísticas de Emergencia (Hostinger / Apache / LiteSpeed PHP)
 * Espejo completo de /server/emergenciasProxy.ts:
 *  - Verifica sesión Supabase JWT (Authorization: Bearer o X-Supabase-Auth) y permisos por rol en cada solicitud
 *  - Solo permite consultas HTTPS en modo lectura hacia cruzverdesv.org
 *  - Cifra credenciales con AES-256-GCM (o respaldo AES-256-CBC+HMAC) en /api/.vault/ (bloqueado por .htaccess)
 *  - Parseo JSON tolerante O(1) en memoria ante salidas de depuración PHP remotas (stdClass Object / notices)
 *  - Soporta Basic Auth, POST JSON, Bearer Login y extracción flexible (arrays, wrappers, diccionarios, columnar)
 */

declare(strict_types=1);

@ini_set('memory_limit', '512M');
@set_time_limit(120);

header('Content-Type: application/json; charset=UTF-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, no-cache, must-revalidate');

// Restringir CORS exclusivamente al mismo host/origen (nunca wildcard en endpoints autenticados)
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$host = $_SERVER['HTTP_HOST'] ?? '';
if ($origin !== '' && $host !== '') {
    $originHost = parse_url($origin, PHP_URL_HOST);
    $originPort = parse_url($origin, PHP_URL_PORT);
    $originAuthority = $originHost . ($originPort ? ':' . $originPort : '');
    if (strcasecmp($originAuthority, $host) === 0) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
        header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Supabase-Auth, X-Requested-With');
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

const DEFAULT_API_URL = 'https://cruzverdesv.org/panel/api/v1/datos/emergencias';
const DEFAULT_SUPABASE_URL = 'https://jdulcedfnxfwjhfdxxsk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_Fsj872ZIHQ3AmAwwT3tD8g_1mORaBhD';
const SUPERADMIN_EMAIL = 'christopher.snap@gmail.com';
const ALLOWED_HOSTS = ['cruzverdesv.org', 'www.cruzverdesv.org'];

function jsonResponse(int $statusCode, array $payload): void {
    http_response_code($statusCode);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function getBearerToken(): string {
    $candidates = [
        $_SERVER['HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['HTTP_X_SUPABASE_AUTH'] ?? '',
    ];
    if (function_exists('apache_request_headers')) {
        $hdrs = apache_request_headers();
        if (is_array($hdrs)) {
            foreach ($hdrs as $k => $v) {
                $lk = strtolower((string)$k);
                if ($lk === 'authorization' || $lk === 'x-supabase-auth') {
                    $candidates[] = (string)$v;
                }
            }
        }
    }
    foreach ($candidates as $header) {
        $trimmed = trim((string)$header);
        if ($trimmed === '') continue;
        if (stripos($trimmed, 'Bearer ') === 0) {
            return trim(substr($trimmed, 7));
        }
    }
    return '';
}

function httpRequest(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 60): array {
    $ch = curl_init($url);
    $finalHeaders = array_merge(['User-Agent: CruzVerdeSV-Miembros/1.0'], $headers);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($method));
    curl_setopt($ch, CURLOPT_HTTPHEADER, $finalHeaders);
    curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 12);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($ch, CURLOPT_ENCODING, '');
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    }
    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return [
        'status' => $status,
        'body' => is_string($raw) ? $raw : '',
        'error' => $err,
    ];
}

function validateAllowlistedUrl(string $rawUrl): array {
    $trimmed = trim($rawUrl);
    if ($trimmed === '') {
        return ['ok' => true, 'url' => DEFAULT_API_URL];
    }
    $parts = parse_url($trimmed);
    if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
        return ['ok' => false, 'error' => 'La URL de la API no tiene un formato válido.'];
    }
    if (strtolower($parts['scheme']) !== 'https') {
        return ['ok' => false, 'error' => 'Solo se permiten conexiones seguras HTTPS.'];
    }
    if (!empty($parts['user']) || !empty($parts['pass'])) {
        return ['ok' => false, 'error' => 'No incluyas usuario ni contraseña directamente dentro de la URL.'];
    }
    $host = strtolower($parts['host']);
    if (!in_array($host, ALLOWED_HOSTS, true)) {
        return ['ok' => false, 'error' => 'El dominio permitido para esta integración es exclusivamente cruzverdesv.org.'];
    }
    return ['ok' => true, 'url' => $trimmed];
}

/**
 * Parseo JSON tolerante y eficiente O(1) en memoria:
 * Limpia prefijos de depuración PHP (ej. Basic ... stdClass Object (...)) o avisos HTML sin copiar
 * la respuesta completa múltiples veces ni agotar memoria en datasets grandes.
 */
function parseJsonTolerant(string $rawText): array {
    $trimmed = trim($rawText);
    if ($trimmed === '') {
        return ['json' => null, 'hadPrefixNoise' => false];
    }

    if ($trimmed[0] === '{' || $trimmed[0] === '[') {
        $direct = json_decode($trimmed, true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($direct)) {
            return ['json' => $direct, 'hadPrefixNoise' => false];
        }
    }

    $lastBrace = strrpos($trimmed, '}');
    $lastBracket = strrpos($trimmed, ']');
    $endPos = max($lastBrace === false ? -1 : $lastBrace, $lastBracket === false ? -1 : $lastBracket);
    if ($endPos < 0) {
        return ['json' => null, 'hadPrefixNoise' => false];
    }

    $expectedOpener = ($lastBracket !== false && $endPos === $lastBracket) ? '[' : '{';
    $prefixWindow = substr($trimmed, 0, min(strlen($trimmed), 32768));
    $candidateStarts = [];

    // Prioridad 1: justo después de cierre de print_r stdClass Object(...) -> ") {" o ") ["
    if (preg_match_all('/\)\s*([\{\[])/', $prefixWindow, $matches, PREG_OFFSET_CAPTURE)) {
        foreach ($matches[1] as $match) {
            if ($match[0] === $expectedOpener) {
                $candidateStarts[] = (int)$match[1];
            }
        }
    }

    // Prioridad 2: inicios JSON válidos en la ventana inicial (omite [catuser_id] de PHP print_r)
    $pattern = $expectedOpener === '{'
        ? '/\{\s*(?:"|\})/'
        : '/\[\s*(?:\{|\[|"|\]|-?\d|true|false|null)/';
    if (preg_match_all($pattern, $prefixWindow, $m2, PREG_OFFSET_CAPTURE)) {
        foreach ($m2[0] as $match) {
            $pos = (int)$match[1];
            if (!in_array($pos, $candidateStarts, true)) {
                $candidateStarts[] = $pos;
            }
            if (count($candidateStarts) >= 25) break;
        }
    }

    if (empty($candidateStarts)) {
        if (preg_match_all('/\{\s*"|\[\s*\{/', $prefixWindow, $m3, PREG_OFFSET_CAPTURE)) {
            foreach ($m3[0] as $match) {
                $candidateStarts[] = (int)$match[1];
                if (count($candidateStarts) >= 15) break;
            }
        }
    }

    $sliceEnd = $endPos + 1;
    $totalLen = strlen($trimmed);
    foreach ($candidateStarts as $start) {
        if ($start >= $sliceEnd) continue;
        $slice = substr($trimmed, $start, $sliceEnd - $start);
        $decoded = json_decode($slice, true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
            return ['json' => $decoded, 'hadPrefixNoise' => ($start > 0 || $sliceEnd < $totalLen)];
        }
    }

    return ['json' => null, 'hadPrefixNoise' => false];
}

function verifySupabaseCaller(): ?array {
    $token = getBearerToken();
    if (strlen($token) < 20 || strlen($token) > 8192) {
        return null;
    }

    $supabaseUrl = rtrim((string)(getenv('VITE_SUPABASE_URL') ?: DEFAULT_SUPABASE_URL), '/');
    $anonKey = trim((string)(getenv('VITE_SUPABASE_ANON_KEY') ?: DEFAULT_SUPABASE_ANON_KEY));

    $userRes = httpRequest('GET', $supabaseUrl . '/auth/v1/user', [
        'apikey: ' . $anonKey,
        'Authorization: Bearer ' . $token,
        'Accept: application/json',
    ], null, 10);

    if ($userRes['status'] < 200 || $userRes['status'] >= 300) {
        return null;
    }

    $userJson = json_decode($userRes['body'], true);
    $userId = trim((string)($userJson['id'] ?? ''));
    $email = strtolower(trim((string)($userJson['email'] ?? '')));
    if ($userId === '') {
        return null;
    }

    $role = 'socorrista';
    $customPerms = [];
    $rolePerms = [];
    $isSuperAdmin = ($email === SUPERADMIN_EMAIL);

    $urRes = httpRequest(
        'GET',
        $supabaseUrl . '/rest/v1/user_roles?id=eq.' . rawurlencode($userId) . '&select=role,custom_permissions',
        [
            'apikey: ' . $anonKey,
            'Authorization: Bearer ' . $token,
            'Accept: application/json',
        ],
        null,
        10
    );
    if ($urRes['status'] >= 200 && $urRes['status'] < 300) {
        $rows = json_decode($urRes['body'], true);
        if (is_array($rows) && isset($rows[0]) && is_array($rows[0])) {
            $role = strtolower(trim((string)($rows[0]['role'] ?? 'socorrista')));
            if (isset($rows[0]['custom_permissions']) && is_array($rows[0]['custom_permissions'])) {
                $customPerms = $rows[0]['custom_permissions'];
            }
        }
    }

    if (!$isSuperAdmin && $role !== '') {
        $rpRes = httpRequest(
            'GET',
            $supabaseUrl . '/rest/v1/role_permissions?role=eq.' . rawurlencode($role) . '&select=permissions',
            [
                'apikey: ' . $anonKey,
                'Authorization: Bearer ' . $token,
                'Accept: application/json',
            ],
            null,
            10
        );
        if ($rpRes['status'] >= 200 && $rpRes['status'] < 300) {
            $rpRows = json_decode($rpRes['body'], true);
            if (is_array($rpRows) && isset($rpRows[0]['permissions']) && is_array($rpRows[0]['permissions'])) {
                $rolePerms = $rpRows[0]['permissions'];
            }
        }
    }

    $isAdmin = $isSuperAdmin || $role === 'admin' || $role === 'superadmin';
    $defaultCanView = $isAdmin || $role === 'director' || $role === 'operador';

    $canView = $isAdmin;
    if (!$canView) {
        if (isset($customPerms['view_estadisticas_emergencias']) && is_bool($customPerms['view_estadisticas_emergencias'])) {
            $canView = $customPerms['view_estadisticas_emergencias'];
        } elseif (isset($rolePerms['view_estadisticas_emergencias']) && is_bool($rolePerms['view_estadisticas_emergencias'])) {
            $canView = $rolePerms['view_estadisticas_emergencias'];
        } else {
            $canView = $defaultCanView;
        }
    }

    $canConfigure = $isAdmin;
    if (!$canConfigure) {
        if (isset($customPerms['emergencias_config_api']) && is_bool($customPerms['emergencias_config_api'])) {
            $canConfigure = $customPerms['emergencias_config_api'];
        } elseif (isset($customPerms['config_estadisticas_emergencias']) && is_bool($customPerms['config_estadisticas_emergencias'])) {
            $canConfigure = $customPerms['config_estadisticas_emergencias'];
        } elseif (isset($rolePerms['emergencias_config_api']) && is_bool($rolePerms['emergencias_config_api'])) {
            $canConfigure = $rolePerms['emergencias_config_api'];
        } elseif (isset($rolePerms['config_estadisticas_emergencias']) && is_bool($rolePerms['config_estadisticas_emergencias'])) {
            $canConfigure = $rolePerms['config_estadisticas_emergencias'];
        }
    }

    return [
        'userId' => $userId,
        'email' => $email,
        'role' => $isSuperAdmin ? 'admin' : $role,
        'isAdmin' => $isAdmin,
        'canView' => $canView,
        'canConfigure' => $canConfigure,
    ];
}

// --- Bóveda cifrada AES-256-GCM (con respaldo AES-256-CBC + HMAC-SHA256) ---
function getVaultDir(): string {
    $primary = __DIR__ . '/.vault';
    if (!is_dir($primary)) {
        @mkdir($primary, 0750, true);
    }
    if (is_dir($primary) && is_writable($primary)) {
        return $primary;
    }
    $fallback = rtrim(sys_get_temp_dir(), '/\\') . '/cvs_emergencias_vault_' . substr(hash('sha256', __DIR__), 0, 10);
    if (!is_dir($fallback)) {
        @mkdir($fallback, 0700, true);
    }
    return $fallback;
}

function getVaultKey(): string {
    $envSecret = trim((string)(getenv('EMERGENCIAS_CRED_SECRET') ?: ''));
    if ($envSecret !== '') {
        return hash('sha256', 'cvs-emerg-vault-v1:' . $envSecret, true);
    }
    $keyFile = getVaultDir() . '/.kdf_seed';
    if (!file_exists($keyFile)) {
        $seed = bin2hex(random_bytes(32));
        @file_put_contents($keyFile, $seed, LOCK_EX);
        @chmod($keyFile, 0600);
    } else {
        $seed = trim((string)@file_get_contents($keyFile));
    }
    return hash('sha256', 'cvs-emerg-vault-v1:' . $seed, true);
}

function encryptVaultSecret(string $plaintext): string {
    $key = getVaultKey();
    if (function_exists('openssl_encrypt')) {
        $iv = random_bytes(12);
        $tag = '';
        $cipher = @openssl_encrypt($plaintext, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
        if (is_string($cipher) && $cipher !== '' && $tag !== '') {
            return 'v1:' . base64_encode($iv) . ':' . base64_encode($tag) . ':' . base64_encode($cipher);
        }
        $ivCbc = random_bytes(16);
        $cipherCbc = @openssl_encrypt($plaintext, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $ivCbc);
        if (is_string($cipherCbc) && $cipherCbc !== '') {
            $mac = hash_hmac('sha256', $ivCbc . $cipherCbc, $key, true);
            return 'v2:' . base64_encode($ivCbc) . ':' . base64_encode($mac) . ':' . base64_encode($cipherCbc);
        }
    }
    throw new RuntimeException('La extensión OpenSSL no está disponible para cifrar credenciales en este servidor.');
}

function decryptVaultSecret(string $payload): string {
    if ($payload === '') return '';
    $parts = explode(':', $payload);
    if (count($parts) !== 4) return '';
    $key = getVaultKey();

    if ($parts[0] === 'v1') {
        $iv = base64_decode($parts[1], true);
        $tag = base64_decode($parts[2], true);
        $cipher = base64_decode($parts[3], true);
        if ($iv === false || $tag === false || $cipher === false) return '';
        $plain = @openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
        return is_string($plain) ? $plain : '';
    }

    if ($parts[0] === 'v2') {
        $iv = base64_decode($parts[1], true);
        $mac = base64_decode($parts[2], true);
        $cipher = base64_decode($parts[3], true);
        if ($iv === false || $mac === false || $cipher === false) return '';
        $expected = hash_hmac('sha256', $iv . $cipher, $key, true);
        if (!hash_equals($expected, $mac)) return '';
        $plain = @openssl_decrypt($cipher, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
        return is_string($plain) ? $plain : '';
    }

    return '';
}

function readVaultData(): array {
    $file = getVaultDir() . '/emergencias_config.json';
    if (!file_exists($file)) {
        return [];
    }
    $raw = @file_get_contents($file);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;
    return is_array($decoded) ? $decoded : [];
}

function writeVaultData(array $data): bool {
    $file = getVaultDir() . '/emergencias_config.json';
    $written = @file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
    if ($written === false) {
        return false;
    }
    @chmod($file, 0600);
    return true;
}

function maskUsername(string $u): string {
    $clean = trim($u);
    if ($clean === '') return '';
    if (strlen($clean) <= 3) return $clean[0] . '**';
    return substr($clean, 0, 2) . '***' . substr($clean, -2);
}

function normalizeAuthMode($raw): string {
    $v = strtolower(trim((string)($raw ?: 'auto')));
    return in_array($v, ['auto', 'basic', 'bearer_login', 'post_body'], true) ? $v : 'auto';
}

function resolveConfig(): array {
    $vault = readVaultData();
    $envUser = trim((string)(getenv('EMERGENCIAS_API_USER') ?: ''));
    $envPass = trim((string)(getenv('EMERGENCIAS_API_PASS') ?: ''));
    $envUrl = trim((string)(getenv('EMERGENCIAS_API_URL') ?: ''));
    $envMode = trim((string)(getenv('EMERGENCIAS_API_AUTH_MODE') ?: ''));
    $envLogin = trim((string)(getenv('EMERGENCIAS_API_LOGIN_URL') ?: ''));

    if ($envUser !== '' && $envPass !== '') {
        $chk = validateAllowlistedUrl($envUrl !== '' ? $envUrl : (string)($vault['url'] ?? DEFAULT_API_URL));
        return [
            'url' => $chk['ok'] ? $chk['url'] : DEFAULT_API_URL,
            'username' => $envUser,
            'password' => $envPass,
            'authMode' => normalizeAuthMode($envMode !== '' ? $envMode : ($vault['authMode'] ?? 'auto')),
            'loginUrl' => $envLogin !== '' ? $envLogin : (string)($vault['loginUrl'] ?? ''),
            'source' => 'env',
            'lastTestedAt' => $vault['lastTestedAt'] ?? null,
            'lastTestOk' => $vault['lastTestOk'] ?? null,
            'updatedBy' => 'Variables de entorno',
            'updatedAt' => $vault['updatedAt'] ?? null,
        ];
    }

    $vUser = trim((string)($vault['username'] ?? ''));
    $vPass = decryptVaultSecret((string)($vault['passwordEnc'] ?? ''));
    $chk = validateAllowlistedUrl((string)($vault['url'] ?? DEFAULT_API_URL));

    if ($vUser !== '' && $vPass !== '') {
        return [
            'url' => $chk['ok'] ? $chk['url'] : DEFAULT_API_URL,
            'username' => $vUser,
            'password' => $vPass,
            'authMode' => normalizeAuthMode($vault['authMode'] ?? 'auto'),
            'loginUrl' => (string)($vault['loginUrl'] ?? ''),
            'source' => 'vault',
            'lastTestedAt' => $vault['lastTestedAt'] ?? null,
            'lastTestOk' => $vault['lastTestOk'] ?? null,
            'updatedBy' => $vault['updatedBy'] ?? null,
            'updatedAt' => $vault['updatedAt'] ?? null,
        ];
    }

    return [
        'url' => $chk['ok'] ? $chk['url'] : DEFAULT_API_URL,
        'username' => $vUser,
        'password' => '',
        'authMode' => normalizeAuthMode($vault['authMode'] ?? 'auto'),
        'loginUrl' => (string)($vault['loginUrl'] ?? ''),
        'source' => 'none',
        'lastTestedAt' => $vault['lastTestedAt'] ?? null,
        'lastTestOk' => null,
        'updatedBy' => $vault['updatedBy'] ?? null,
        'updatedAt' => $vault['updatedAt'] ?? null,
    ];
}

function isListArray(array $arr): bool {
    if (function_exists('array_is_list')) {
        return array_is_list($arr);
    }
    if ($arr === []) return true;
    return array_keys($arr) === range(0, count($arr) - 1);
}

function isAssocRecord(array $arr): bool {
    return $arr !== [] && !isListArray($arr);
}

function isLikelyErrorEnvelope(array $arr): bool {
    $keys = array_map('strtolower', array_keys($arr));
    return count($keys) <= 4 && in_array('status', $keys, true) && (in_array('error', $keys, true) || in_array('messages', $keys, true));
}

function convertColumnarRows(array $columns, array $rows): array {
    $headers = [];
    foreach ($columns as $idx => $c) {
        if (is_string($c) && trim($c) !== '') {
            $headers[] = trim($c);
        } elseif (is_array($c) && isset($c['name']) && is_string($c['name'])) {
            $headers[] = trim($c['name']);
        } else {
            $headers[] = 'col_' . ($idx + 1);
        }
    }
    $out = [];
    foreach ($rows as $r) {
        if (!is_array($r)) continue;
        $rec = [];
        foreach ($headers as $i => $h) {
            $rec[$h] = $r[$i] ?? null;
        }
        $out[] = $rec;
    }
    return $out;
}

function extractRecords(array $payload, int $depth = 0): array {
    if ($depth > 4) {
        return ['records' => [], 'totalReported' => 0, 'nextPageUrl' => null, 'structureHint' => 'max_depth'];
    }

    if (isListArray($payload)) {
        $objs = array_values(array_filter($payload, function ($item) {
            return is_array($item) && isAssocRecord($item);
        }));
        if (count($objs) > 0 || count($payload) === 0) {
            return ['records' => $objs, 'totalReported' => count($objs), 'nextPageUrl' => null, 'structureHint' => 'root_array'];
        }
        if (isset($payload[0]) && is_array($payload[0]) && count($payload) > 1) {
            $allStrings = true;
            foreach ($payload[0] as $h) {
                if (!is_string($h)) { $allStrings = false; break; }
            }
            if ($allStrings) {
                $converted = convertColumnarRows($payload[0], array_slice($payload, 1));
                return ['records' => $converted, 'totalReported' => count($converted), 'nextPageUrl' => null, 'structureHint' => 'matrix_array'];
            }
        }
        return ['records' => [], 'totalReported' => 0, 'nextPageUrl' => null, 'structureHint' => 'primitive_array'];
    }

    // Formato tabular { columns/headers: [...], rows/data: [[...]] }
    $cols = $payload['columns'] ?? $payload['headers'] ?? $payload['fields'] ?? null;
    $matRows = $payload['rows'] ?? $payload['data'] ?? $payload['values'] ?? null;
    if (is_array($cols) && is_array($matRows) && isset($matRows[0]) && is_array($matRows[0]) && isListArray($matRows[0])) {
        $converted = convertColumnarRows($cols, $matRows);
        return ['records' => $converted, 'totalReported' => count($converted), 'nextPageUrl' => null, 'structureHint' => 'columnar'];
    }

    $next = is_string($payload['next_page_url'] ?? null)
        ? $payload['next_page_url']
        : (is_string($payload['next'] ?? null)
            ? $payload['next']
            : (is_string($payload['links']['next'] ?? null) ? $payload['links']['next'] : null));
    $totalOuter = is_numeric($payload['total'] ?? null)
        ? (int)$payload['total']
        : (is_numeric($payload['meta']['total'] ?? null)
            ? (int)$payload['meta']['total']
            : (is_numeric($payload['count'] ?? null) ? (int)$payload['count'] : null));

    $keys = [
        'datos_actual', 'data', 'emergencias', 'registros', 'results', 'items', 'rows', 'records',
        'datos', 'servicios', 'incidentes', 'listado', 'lista', 'reportes',
        'atenciones', 'casos', 'eventos', 'respuesta', 'response', 'payload',
        'body', 'content', 'emergencia'
    ];
    foreach ($keys as $k) {
        if (!isset($payload[$k]) || !is_array($payload[$k])) continue;
        if (isListArray($payload[$k])) {
            $objs = array_values(array_filter($payload[$k], function ($item) {
                return is_array($item) && isAssocRecord($item);
            }));
            return [
                'records' => $objs,
                'totalReported' => $totalOuter ?? count($objs),
                'nextPageUrl' => $next,
                'structureHint' => 'wrapped:' . $k,
            ];
        }
        $nested = extractRecords($payload[$k], $depth + 1);
        if (count($nested['records']) > 0) {
            return [
                'records' => $nested['records'],
                'totalReported' => $nested['totalReported'] ?? $totalOuter,
                'nextPageUrl' => $nested['nextPageUrl'] ?? $next,
                'structureHint' => $k . '.' . $nested['structureHint'],
            ];
        }
    }

    // Buscar cualquier otra clave que contenga un arreglo de registros
    foreach ($payload as $k => $val) {
        if (is_array($val) && isListArray($val)) {
            $objs = array_values(array_filter($val, function ($item) {
                return is_array($item) && isAssocRecord($item);
            }));
            if (count($objs) > 0) {
                return [
                    'records' => $objs,
                    'totalReported' => $totalOuter ?? count($objs),
                    'nextPageUrl' => $next,
                    'structureHint' => 'discovered:' . $k,
                ];
            }
        }
    }

    // Objeto asociativo / diccionario de registros (común en PHP json_encode tras array_filter)
    $values = array_values($payload);
    $objVals = array_values(array_filter($values, function ($item) {
        return is_array($item) && isAssocRecord($item);
    }));
    if (count($objVals) >= 2 && (count($objVals) / max(1, count($values))) >= 0.7) {
        return [
            'records' => $objVals,
            'totalReported' => count($objVals),
            'nextPageUrl' => null,
            'structureHint' => 'dict_of_records',
        ];
    }

    // Registro único directo
    if ($depth === 0 && count($payload) >= 3 && !isLikelyErrorEnvelope($payload)) {
        foreach ($values as $v) {
            if (is_string($v) || is_int($v) || is_float($v)) {
                return [
                    'records' => [$payload],
                    'totalReported' => 1,
                    'nextPageUrl' => null,
                    'structureHint' => 'single_record',
                ];
            }
        }
    }

    return ['records' => [], 'totalReported' => 0, 'nextPageUrl' => null, 'structureHint' => 'empty_object'];
}

function extractUpstreamError(?array $json, int $status): string {
    $msg = '';
    if (is_array($json)) {
        if (isset($json['messages']['error']) && is_string($json['messages']['error'])) {
            $msg = $json['messages']['error'];
        } elseif (isset($json['messages']) && is_string($json['messages'])) {
            $msg = $json['messages'];
        } elseif (isset($json['messages']) && is_array($json['messages'])) {
            $msg = implode(' ', array_filter($json['messages'], 'is_string'));
        } elseif (isset($json['message']) && is_string($json['message'])) {
            $msg = $json['message'];
        } elseif (isset($json['error']) && is_string($json['error'])) {
            $msg = $json['error'];
        }
    }
    if (trim($msg) !== '') {
        if ($status === 401) {
            return 'API Cruz Verde (HTTP 401): ' . trim($msg) . ' Verifica el usuario y la contraseña registrados en cruzverdesv.org/panel.';
        }
        return 'API Cruz Verde (HTTP ' . $status . '): ' . trim($msg);
    }
    if ($status === 401) {
        return 'Credenciales rechazadas por la API de Cruz Verde (HTTP 401). Verifica el usuario y contraseña en cruzverdesv.org/panel.';
    }
    return 'La API externa respondió con error HTTP ' . $status . '.';
}

function extractTokenFromPayload(?array $payload): string {
    if (!is_array($payload)) return '';
    foreach (['token', 'access_token', 'jwt', 'bearer', 'api_token'] as $k) {
        if (isset($payload[$k]) && is_string($payload[$k]) && strlen(trim($payload[$k])) > 8) {
            return trim($payload[$k]);
        }
    }
    if (isset($payload['data']) && is_array($payload['data'])) {
        return extractTokenFromPayload($payload['data']);
    }
    return '';
}

function performUpstreamPageRequest(
    string $url,
    string $user,
    string $pass,
    string $authMode,
    string $loginUrl,
    int $timeout
): array {
    $basic = base64_encode($user . ':' . $pass);

    $doBasic = function () use ($url, $basic, $timeout) {
        $res = httpRequest('GET', $url, [
            'Authorization: Basic ' . $basic,
            'Accept: application/json',
        ], null, $timeout);
        return [$res, 'basic'];
    };

    $doPost = function () use ($url, $basic, $user, $pass, $timeout) {
        $payload = json_encode([
            'username' => $user,
            'user' => $user,
            'usuario' => $user,
            'password' => $pass,
        ]);
        $res = httpRequest('POST', $url, [
            'Authorization: Basic ' . $basic,
            'Content-Type: application/json',
            'Accept: application/json',
        ], $payload ?: '{}', $timeout);
        return [$res, 'post_body'];
    };

    $doBearer = function () use ($url, $user, $pass, $loginUrl, $timeout) {
        if ($loginUrl === '') {
            throw new RuntimeException('Para autenticación con Token (Bearer) debes indicar la URL de inicio de sesión en cruzverdesv.org.');
        }
        $lchk = validateAllowlistedUrl($loginUrl);
        if (!$lchk['ok']) {
            throw new RuntimeException($lchk['error']);
        }
        $loginPayload = json_encode([
            'username' => $user,
            'user' => $user,
            'usuario' => $user,
            'email' => $user,
            'password' => $pass,
            'clave' => $pass,
        ]);
        $lres = httpRequest('POST', $lchk['url'], [
            'Content-Type: application/json',
            'Accept: application/json',
        ], $loginPayload ?: '{}', 15);
        $lParsed = parseJsonTolerant($lres['body']);
        if ($lres['status'] < 200 || $lres['status'] >= 300) {
            throw new RuntimeException(extractUpstreamError($lParsed['json'], $lres['status']));
        }
        $token = extractTokenFromPayload($lParsed['json']);
        if ($token === '') {
            throw new RuntimeException('El endpoint de inicio de sesión no devolvió un token Bearer.');
        }
        $res = httpRequest('GET', $url, [
            'Authorization: Bearer ' . $token,
            'Accept: application/json',
        ], null, $timeout);
        return [$res, 'bearer_login'];
    };

    if ($authMode === 'basic') return $doBasic();
    if ($authMode === 'post_body') return $doPost();
    if ($authMode === 'bearer_login') return $doBearer();

    [$first, $used] = $doBasic();
    if ($first['status'] >= 200 && $first['status'] < 300) {
        return [$first, $used];
    }
    if (($first['status'] === 401 || $first['status'] === 403) && $loginUrl !== '') {
        return $doBearer();
    }
    if ($first['status'] === 405) {
        return $doPost();
    }
    return [$first, $used];
}

function fetchUpstreamRecords(
    string $url,
    string $user,
    string $pass,
    string $authMode = 'auto',
    string $loginUrl = '',
    int $maxPages = 20,
    int $timeout = 60,
    int $maxRecords = 120000
): array {
    $nextUrl = $url;
    $visited = [];
    $all = [];
    $pages = 0;
    $limitHit = false;
    $totalReported = null;
    $usedAuth = $authMode;
    $hadPrefixNoise = false;
    $rawTopKeys = [];
    $rawStructureHint = 'unknown';
    $upstreamTimestamp = null;

    while ($nextUrl !== null && $pages < $maxPages && count($all) < $maxRecords) {
        if (isset($visited[$nextUrl])) break;
        $visited[$nextUrl] = true;

        $chk = validateAllowlistedUrl($nextUrl);
        if (!$chk['ok']) {
            throw new RuntimeException($chk['error']);
        }

        [$res, $usedAuth] = performUpstreamPageRequest($chk['url'], $user, $pass, $authMode, $loginUrl, $timeout);

        if ($res['error'] !== '' && $res['status'] === 0) {
            throw new RuntimeException('No se pudo conectar con cruzverdesv.org: ' . $res['error']);
        }

        $parsed = parseJsonTolerant($res['body']);
        if ($parsed['hadPrefixNoise']) $hadPrefixNoise = true;

        if ($res['status'] < 200 || $res['status'] >= 300) {
            throw new RuntimeException(extractUpstreamError($parsed['json'], $res['status']));
        }
        if (!is_array($parsed['json'])) {
            throw new RuntimeException('La API respondió HTTP ' . $res['status'] . ' pero no devolvió un JSON válido.');
        }

        if ($pages === 0 && !isListArray($parsed['json'])) {
            $rawTopKeys = array_slice(array_keys($parsed['json']), 0, 20);
            if (isset($parsed['json']['timestamp']) && is_string($parsed['json']['timestamp']) && trim($parsed['json']['timestamp']) !== '') {
                $upstreamTimestamp = trim($parsed['json']['timestamp']);
            }
        }

        $ext = extractRecords($parsed['json']);
        if ($pages === 0) {
            $rawStructureHint = $ext['structureHint'];
        }
        $pages++;
        if ($totalReported === null && $ext['totalReported'] !== null) {
            $totalReported = $ext['totalReported'];
        }
        foreach ($ext['records'] as $rec) {
            $all[] = $rec;
            if (count($all) >= $maxRecords) {
                $limitHit = true;
                break;
            }
        }
        $nextUrl = $ext['nextPageUrl'];
    }

    return [
        'records' => $all,
        'pagesFetched' => $pages,
        'truncated' => ($nextUrl !== null || $limitHit),
        'totalReported' => $totalReported,
        'usedAuth' => $usedAuth,
        'hadPrefixNoise' => $hadPrefixNoise,
        'rawTopKeys' => $rawTopKeys,
        'rawStructureHint' => $rawStructureHint,
        'upstreamTimestamp' => $upstreamTimestamp,
    ];
}

// --- Enrutamiento ---
$caller = verifySupabaseCaller();
if ($caller === null) {
    jsonResponse(401, ['error' => 'Sesión no válida o expirada. Inicia sesión nuevamente.']);
}

$action = strtolower(trim((string)($_GET['action'] ?? 'status')));
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($action === 'status' && $method === 'GET') {
    if (!$caller['canView'] && !$caller['canConfigure']) {
        jsonResponse(403, ['error' => 'No tienes permiso para consultar Estadísticas de Emergencias.']);
    }
    $cfg = resolveConfig();
    jsonResponse(200, [
        'configured' => ($cfg['username'] !== '' && $cfg['password'] !== ''),
        'source' => $cfg['source'],
        'url' => $cfg['url'],
        'authMode' => $cfg['authMode'],
        'loginUrl' => $cfg['loginUrl'],
        'usernameMasked' => $cfg['username'] !== '' ? maskUsername($cfg['username']) : '',
        'username' => ($caller['canConfigure'] && $cfg['source'] !== 'env') ? $cfg['username'] : null,
        'hasPassword' => $cfg['password'] !== '',
        'lastTestedAt' => $cfg['lastTestedAt'],
        'lastTestOk' => $cfg['lastTestOk'],
        'updatedBy' => $cfg['updatedBy'],
        'updatedAt' => $cfg['updatedAt'],
        'canConfigure' => $caller['canConfigure'],
    ]);
}

if ($action === 'config' && $method === 'POST') {
    if (!$caller['canConfigure']) {
        jsonResponse(403, ['error' => 'Solo los administradores pueden configurar las credenciales de la API.']);
    }
    $body = json_decode((string)file_get_contents('php://input'), true) ?: [];
    $chk = validateAllowlistedUrl((string)($body['url'] ?? DEFAULT_API_URL));
    if (!$chk['ok']) {
        jsonResponse(400, ['error' => $chk['error']]);
    }
    $loginUrl = trim((string)($body['loginUrl'] ?? ''));
    if ($loginUrl !== '') {
        $lchk = validateAllowlistedUrl($loginUrl);
        if (!$lchk['ok']) {
            jsonResponse(400, ['error' => $lchk['error']]);
        }
    }
    $username = trim((string)($body['username'] ?? ''));
    $password = (string)($body['password'] ?? '');
    $existing = resolveConfig();
    if ($username === '') {
        jsonResponse(400, ['error' => 'El usuario de la API REST es obligatorio.']);
    }
    $passToStore = trim($password) !== '' ? $password : ($existing['source'] === 'vault' ? $existing['password'] : '');
    if ($passToStore === '') {
        jsonResponse(400, ['error' => 'Debes ingresar la contraseña de la API REST.']);
    }

    try {
        $encrypted = encryptVaultSecret($passToStore);
    } catch (Throwable $e) {
        jsonResponse(500, ['error' => $e->getMessage()]);
    }

    $vault = readVaultData();
    $vault['url'] = $chk['url'];
    $vault['username'] = $username;
    $vault['passwordEnc'] = $encrypted;
    $vault['authMode'] = normalizeAuthMode($body['authMode'] ?? 'auto');
    $vault['loginUrl'] = $loginUrl;
    $vault['updatedBy'] = $caller['email'] ?: $caller['role'];
    $vault['updatedAt'] = gmdate('c');

    if (!writeVaultData($vault)) {
        jsonResponse(500, ['error' => 'El servidor no tiene permiso de escritura en la bóveda (/api/.vault). Verifica permisos de carpeta en el hosting.']);
    }

    jsonResponse(200, [
        'success' => true,
        'message' => 'Credenciales guardadas y cifradas de forma segura en el servidor.',
        'configured' => true,
        'url' => $chk['url'],
        'authMode' => $vault['authMode'],
        'usernameMasked' => maskUsername($username),
    ]);
}

if ($action === 'config' && $method === 'DELETE') {
    if (!$caller['canConfigure']) {
        jsonResponse(403, ['error' => 'Solo los administradores pueden eliminar estas credenciales.']);
    }
    $vault = readVaultData();
    unset($vault['username'], $vault['passwordEnc'], $vault['lastTestedAt'], $vault['lastTestOk']);
    writeVaultData($vault);
    jsonResponse(200, ['success' => true, 'message' => 'Credenciales eliminadas del servidor.']);
}

if ($action === 'test' && $method === 'POST') {
    if (!$caller['canConfigure']) {
        jsonResponse(403, ['error' => 'Solo los administradores pueden probar credenciales de la API.']);
    }
    $body = json_decode((string)file_get_contents('php://input'), true) ?: [];
    $saved = resolveConfig();
    $chk = validateAllowlistedUrl((string)(($body['url'] ?? '') !== '' ? $body['url'] : $saved['url']));
    if (!$chk['ok']) {
        jsonResponse(400, ['success' => false, 'error' => $chk['error']]);
    }
    $loginUrl = trim((string)(isset($body['loginUrl']) ? $body['loginUrl'] : $saved['loginUrl']));
    if ($loginUrl !== '') {
        $lchk = validateAllowlistedUrl($loginUrl);
        if (!$lchk['ok']) {
            jsonResponse(400, ['success' => false, 'error' => $lchk['error']]);
        }
    }
    $u = trim((string)(($body['username'] ?? '') !== '' ? $body['username'] : $saved['username']));
    $p = (string)(($body['password'] ?? '') !== '' ? $body['password'] : $saved['password']);
    $mode = normalizeAuthMode(($body['authMode'] ?? '') !== '' ? $body['authMode'] : $saved['authMode']);
    if ($u === '' || $p === '') {
        jsonResponse(400, ['success' => false, 'error' => 'Ingresa usuario y contraseña para probar la conexión.']);
    }

    $t0 = microtime(true);
    try {
        $res = fetchUpstreamRecords($chk['url'], $u, $p, $mode, $loginUrl, 1, 25);
        $elapsed = (int)round((microtime(true) - $t0) * 1000);
        $vault = readVaultData();
        $vault['lastTestedAt'] = gmdate('c');
        $vault['lastTestOk'] = true;
        writeVaultData($vault);

        $sampleFields = count($res['records']) > 0 ? array_slice(array_keys($res['records'][0]), 0, 35) : [];
        jsonResponse(200, [
            'success' => true,
            'message' => count($res['records']) > 0
                ? 'Conexión exitosa con Cruz Verde API (' . count($res['records']) . ' registro(s) en la primera página).'
                : 'Conexión exitosa (HTTP 200), pero la API no devolvió registros en esta consulta.',
            'usedAuth' => $res['usedAuth'],
            'sampleCount' => count($res['records']),
            'totalReported' => $res['totalReported'],
            'sampleFields' => $sampleFields,
            'rawTopKeys' => $res['rawTopKeys'],
            'rawStructureHint' => $res['rawStructureHint'],
            'hadPrefixNoise' => $res['hadPrefixNoise'],
            'elapsedMs' => $elapsed,
        ]);
    } catch (Throwable $e) {
        $vault = readVaultData();
        $vault['lastTestedAt'] = gmdate('c');
        $vault['lastTestOk'] = false;
        writeVaultData($vault);
        jsonResponse(502, ['success' => false, 'error' => $e->getMessage()]);
    }
}

if ($action === 'datos' && $method === 'GET') {
    $isWidgetMode = (($_GET['mode'] ?? '') === 'dashboard_widget');
    if (!$caller['canView'] && !$isWidgetMode) {
        jsonResponse(403, ['error' => 'No tienes permiso para acceder a Estadísticas de Emergencias.']);
    }
    $cfg = resolveConfig();
    if ($cfg['username'] === '' || $cfg['password'] === '') {
        jsonResponse(503, [
            'code' => 'NOT_CONFIGURED',
            'error' => 'La conexión a la API REST de emergencias aún no ha sido configurada por un administrador.',
        ]);
    }

    $targetUrl = $cfg['url'];
    if (($_GET['upstream_filter'] ?? '') === '1') {
        $params = [];
        $qFrom = trim((string)($_GET['desde'] ?? $_GET['fecha_inicio'] ?? ''));
        $qTo = trim((string)($_GET['hasta'] ?? $_GET['fecha_fin'] ?? ''));
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $qFrom)) {
            $params['fecha_inicio'] = $qFrom;
            $params['desde'] = $qFrom;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $qTo)) {
            $params['fecha_fin'] = $qTo;
            $params['hasta'] = $qTo;
        }
        if (!empty($params)) {
            $sep = strpos($targetUrl, '?') === false ? '?' : '&';
            $targetUrl .= $sep . http_build_query($params);
        }
    }

    try {
        $res = fetchUpstreamRecords($targetUrl, $cfg['username'], $cfg['password'], $cfg['authMode'], $cfg['loginUrl'], 20, 60, 120000);
        $recordsOut = $res['records'];
        if (!$caller['canView'] && $isWidgetMode) {
            $piiKeys = ['nombre', 'paciente', 'nombre_paciente', 'persona', 'nombre_completo', 'afectado', 'victima', 'identidad', 'dui', 'telefono', 'celular'];
            $sanitized = [];
            foreach ($recordsOut as $row) {
                if (!is_array($row)) continue;
                $clean = [];
                foreach ($row as $k => $v) {
                    if (!in_array(strtolower(trim((string)$k)), $piiKeys, true)) {
                        $clean[$k] = $v;
                    }
                }
                $sanitized[] = $clean;
            }
            $recordsOut = $sanitized;
        }
        jsonResponse(200, [
            'records' => $recordsOut,
            'meta' => [
                'count' => count($recordsOut),
                'totalReported' => $res['totalReported'],
                'pagesFetched' => $res['pagesFetched'],
                'truncated' => $res['truncated'],
                'usedAuth' => $res['usedAuth'],
                'hadPrefixNoise' => $res['hadPrefixNoise'],
                'rawTopKeys' => $res['rawTopKeys'],
                'rawStructureHint' => $res['rawStructureHint'],
                'upstreamTimestamp' => $res['upstreamTimestamp'],
                'fetchedAt' => gmdate('c'),
                'cached' => false,
                'anonymized' => (!$caller['canView'] && $isWidgetMode),
                'sourceUrl' => $cfg['url'],
            ],
        ]);
    } catch (Throwable $e) {
        jsonResponse(502, ['error' => $e->getMessage()]);
    }
}

jsonResponse(404, ['error' => 'Acción no reconocida.']);
