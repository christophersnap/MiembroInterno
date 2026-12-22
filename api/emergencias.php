<?php
/**
 * Cruz Verde Salvadoreña - Proxy Seguro de Estadísticas de Emergencia (Hostinger / Apache PHP)
 * Espejo seguro de /server/emergenciasProxy.ts:
 *  - Verifica sesión Supabase JWT (Authorization: Bearer) y permisos por rol en cada solicitud
 *  - Solo permite consultas HTTPS en modo lectura hacia cruzverdesv.org
 *  - Cifra credenciales con AES-256-GCM en /api/.vault/ (bloqueado por .htaccess) o usa variables de entorno
 *  - Parseo JSON tolerante ante salidas de depuración PHP remotas
 */

declare(strict_types=1);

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
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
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
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($header === '' && function_exists('apache_request_headers')) {
        $hdrs = apache_request_headers();
        foreach ($hdrs as $k => $v) {
            if (strtolower((string)$k) === 'authorization') {
                $header = (string)$v;
                break;
            }
        }
    }
    if (stripos($header, 'Bearer ') === 0) {
        return trim(substr($header, 7));
    }
    return '';
}

function httpRequest(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 18): array {
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($method));
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 8);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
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

function parseJsonTolerant(string $rawText): array {
    $trimmed = trim($rawText);
    if ($trimmed === '') {
        return ['json' => null, 'hadPrefixNoise' => false];
    }
    $direct = json_decode($trimmed, true);
    if (json_last_error() === JSON_ERROR_NONE && is_array($direct)) {
        return ['json' => $direct, 'hadPrefixNoise' => false];
    }

    $len = strlen($trimmed);
    $lastChar = $trimmed[$len - 1];
    $preferred = $lastChar === ']' ? '[' : ($lastChar === '}' ? '{' : '');
    $candidates = [];
    for ($i = 0; $i < $len; $i++) {
        $ch = $trimmed[$i];
        if (($ch === '{' || $ch === '[') && ($preferred === '' || $ch === $preferred)) {
            $candidates[] = $i;
        }
    }

    $count = count($candidates);
    $maxAttempts = min($count, 60);
    for ($k = 0; $k < $maxAttempts; $k++) {
        $start = $candidates[$k];
        $decoded = json_decode(substr($trimmed, $start), true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
            return ['json' => $decoded, 'hadPrefixNoise' => $start > 0];
        }
    }
    for ($k = $count - 1; $k >= max(0, $count - 60); $k--) {
        $start = $candidates[$k];
        $decoded = json_decode(substr($trimmed, $start), true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
            return ['json' => $decoded, 'hadPrefixNoise' => $start > 0];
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
    ], null, 8);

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
        8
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
            8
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
        if (isset($customPerms['config_estadisticas_emergencias']) && is_bool($customPerms['config_estadisticas_emergencias'])) {
            $canConfigure = $customPerms['config_estadisticas_emergencias'];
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

// --- Bóveda cifrada AES-256-GCM en /api/.vault/ ---
function getVaultDir(): string {
    $dir = __DIR__ . '/.vault';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    return $dir;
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
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plaintext, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) {
        return '';
    }
    return 'v1:' . base64_encode($iv) . ':' . base64_encode($tag) . ':' . base64_encode($cipher);
}

function decryptVaultSecret(string $payload): string {
    if (strpos($payload, 'v1:') !== 0) {
        return '';
    }
    $parts = explode(':', $payload);
    if (count($parts) !== 4) {
        return '';
    }
    $iv = base64_decode($parts[1], true);
    $tag = base64_decode($parts[2], true);
    $cipher = base64_decode($parts[3], true);
    if ($iv === false || $tag === false || $cipher === false) {
        return '';
    }
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', getVaultKey(), OPENSSL_RAW_DATA, $iv, $tag);
    return is_string($plain) ? $plain : '';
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

function writeVaultData(array $data): void {
    $file = getVaultDir() . '/emergencias_config.json';
    @file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
    @chmod($file, 0600);
}

function maskUsername(string $u): string {
    $clean = trim($u);
    if ($clean === '') return '';
    if (strlen($clean) <= 3) return $clean[0] . '**';
    return substr($clean, 0, 2) . '***' . substr($clean, -2);
}

function resolveConfig(): array {
    $vault = readVaultData();
    $envUser = trim((string)(getenv('EMERGENCIAS_API_USER') ?: ''));
    $envPass = trim((string)(getenv('EMERGENCIAS_API_PASS') ?: ''));
    $envUrl = trim((string)(getenv('EMERGENCIAS_API_URL') ?: ''));
    $envMode = trim((string)(getenv('EMERGENCIAS_API_AUTH_MODE') ?: ''));
    $envLogin = trim((string)(getenv('EMERGENCIAS_API_LOGIN_URL') ?: ''));

    if ($envUser !== '' && $envPass !== '') {
        $chk = validateAllowlistedUrl($envUrl !== '' ? $envUrl : ($vault['url'] ?? DEFAULT_API_URL));
        return [
            'url' => $chk['ok'] ? $chk['url'] : DEFAULT_API_URL,
            'username' => $envUser,
            'password' => $envPass,
            'authMode' => $envMode !== '' ? $envMode : ($vault['authMode'] ?? 'auto'),
            'loginUrl' => $envLogin !== '' ? $envLogin : ($vault['loginUrl'] ?? ''),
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
            'authMode' => (string)($vault['authMode'] ?? 'auto'),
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
        'authMode' => (string)($vault['authMode'] ?? 'auto'),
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

function extractRecords(array $payload): array {
    if (isListArray($payload)) {
        $rows = array_values(array_filter($payload, 'is_array'));
        return ['records' => $rows, 'totalReported' => count($rows), 'nextPageUrl' => null];
    }
    $keys = ['data', 'emergencias', 'registros', 'results', 'items', 'rows', 'records', 'datos', 'servicios', 'incidentes'];
    foreach ($keys as $k) {
        if (!isset($payload[$k]) || !is_array($payload[$k])) continue;
        if (isListArray($payload[$k])) {
            $rows = array_values(array_filter($payload[$k], 'is_array'));
            $next = is_string($payload['next_page_url'] ?? null) ? $payload['next_page_url'] : null;
            $total = is_numeric($payload['total'] ?? null) ? (int)$payload['total'] : count($rows);
            return ['records' => $rows, 'totalReported' => $total, 'nextPageUrl' => $next];
        }
        $nested = extractRecords($payload[$k]);
        if (count($nested['records']) > 0) return $nested;
    }
    return ['records' => [], 'totalReported' => 0, 'nextPageUrl' => null];
}

function extractUpstreamError(?array $json, int $status): string {
    $msg = '';
    if (is_array($json)) {
        if (isset($json['messages']['error']) && is_string($json['messages']['error'])) {
            $msg = $json['messages']['error'];
        } elseif (isset($json['messages']) && is_string($json['messages'])) {
            $msg = $json['messages'];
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

function fetchUpstreamRecords(string $url, string $user, string $pass, int $maxPages = 15): array {
    $basic = base64_encode($user . ':' . $pass);
    $nextUrl = $url;
    $visited = [];
    $all = [];
    $pages = 0;
    $totalReported = null;

    while ($nextUrl !== null && $pages < $maxPages && count($all) < 25000) {
        if (isset($visited[$nextUrl])) break;
        $visited[$nextUrl] = true;

        $chk = validateAllowlistedUrl($nextUrl);
        if (!$chk['ok']) {
            throw new RuntimeException($chk['error']);
        }

        $res = httpRequest('GET', $chk['url'], [
            'Authorization: Basic ' . $basic,
            'Accept: application/json',
        ], null, 20);

        if ($res['error'] !== '' && $res['status'] === 0) {
            throw new RuntimeException('No se pudo conectar con cruzverdesv.org: ' . $res['error']);
        }

        $parsed = parseJsonTolerant($res['body']);
        if ($res['status'] < 200 || $res['status'] >= 300) {
            throw new RuntimeException(extractUpstreamError($parsed['json'], $res['status']));
        }
        if (!is_array($parsed['json'])) {
            throw new RuntimeException('La API no devolvió un JSON válido.');
        }

        $ext = extractRecords($parsed['json']);
        $pages++;
        if ($totalReported === null && $ext['totalReported'] !== null) {
            $totalReported = $ext['totalReported'];
        }
        foreach ($ext['records'] as $rec) {
            $all[] = $rec;
            if (count($all) >= 25000) break;
        }
        $nextUrl = $ext['nextPageUrl'];
    }

    return [
        'records' => $all,
        'pagesFetched' => $pages,
        'truncated' => $nextUrl !== null,
        'totalReported' => $totalReported,
        'usedAuth' => 'basic',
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

    $vault = readVaultData();
    $vault['url'] = $chk['url'];
    $vault['username'] = $username;
    $vault['passwordEnc'] = encryptVaultSecret($passToStore);
    $vault['authMode'] = (string)($body['authMode'] ?? 'auto');
    $vault['loginUrl'] = $loginUrl;
    $vault['updatedBy'] = $caller['email'] ?: $caller['role'];
    $vault['updatedAt'] = gmdate('c');
    writeVaultData($vault);

    jsonResponse(200, [
        'success' => true,
        'message' => 'Credenciales guardadas y cifradas de forma segura en el servidor.',
        'configured' => true,
        'url' => $chk['url'],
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
    $u = trim((string)(($body['username'] ?? '') !== '' ? $body['username'] : $saved['username']));
    $p = (string)(($body['password'] ?? '') !== '' ? $body['password'] : $saved['password']);
    if ($u === '' || $p === '') {
        jsonResponse(400, ['success' => false, 'error' => 'Ingresa usuario y contraseña para probar la conexión.']);
    }

    $t0 = microtime(true);
    try {
        $res = fetchUpstreamRecords($chk['url'], $u, $p, 1);
        $elapsed = (int)round((microtime(true) - $t0) * 1000);
        $vault = readVaultData();
        $vault['lastTestedAt'] = gmdate('c');
        $vault['lastTestOk'] = true;
        writeVaultData($vault);

        $sampleFields = count($res['records']) > 0 ? array_slice(array_keys($res['records'][0]), 0, 25) : [];
        jsonResponse(200, [
            'success' => true,
            'message' => 'Conexión exitosa con Cruz Verde API (' . count($res['records']) . ' registro(s) en la primera página).',
            'usedAuth' => $res['usedAuth'],
            'sampleCount' => count($res['records']),
            'totalReported' => $res['totalReported'],
            'sampleFields' => $sampleFields,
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
    if (!$caller['canView']) {
        jsonResponse(403, ['error' => 'No tienes permiso para acceder a Estadísticas de Emergencias.']);
    }
    $cfg = resolveConfig();
    if ($cfg['username'] === '' || $cfg['password'] === '') {
        jsonResponse(503, [
            'code' => 'NOT_CONFIGURED',
            'error' => 'La conexión a la API REST de emergencias aún no ha sido configurada por un administrador.',
        ]);
    }
    try {
        $res = fetchUpstreamRecords($cfg['url'], $cfg['username'], $cfg['password']);
        jsonResponse(200, [
            'records' => $res['records'],
            'meta' => [
                'count' => count($res['records']),
                'totalReported' => $res['totalReported'],
                'pagesFetched' => $res['pagesFetched'],
                'truncated' => $res['truncated'],
                'usedAuth' => $res['usedAuth'],
                'fetchedAt' => gmdate('c'),
                'cached' => false,
                'sourceUrl' => $cfg['url'],
            ],
        ]);
    } catch (Throwable $e) {
        jsonResponse(502, ['error' => $e->getMessage()]);
    }
}

jsonResponse(404, ['error' => 'Acción no reconocida.']);
