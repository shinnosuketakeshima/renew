<?php
/**
 * Beインターナショナル 資料請求・お問い合わせ メール送信スクリプト
 */

// 警告出力で Location ヘッダが無効になると、メールは届いても完了ページに着かず計測できない
ob_start();

// --- 設定 ---
// 管理者メールアドレス
$to = 'info@be-intl.com';
// メールの件名
$subject_prefix = '【資料請求・お問い合わせ】';
// 完了後のリダイレクト先（sent=1 と t は資料請求1件ごとの計測用）
$thanks_page = '/thanks.html?sent=1&t=' . rawurlencode(bin2hex(random_bytes(8)));
// エラー時の戻り先
$error_page = 'postmail.html';

// 文字コード設定（フォームは UTF-8。uni で mb_send_mail の JIS 変換を避ける）
mb_language('uni');
mb_internal_encoding('UTF-8');

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    ob_end_clean();
    header("Location: " . $error_page);
    exit;
}

function formError($status, $message) {
    ob_end_clean();
    http_response_code($status);
    header('Content-Type: text/html; charset=UTF-8');
    echo '<!doctype html><html lang="ja"><meta charset="utf-8"><title>送信エラー</title><p>'
        . htmlspecialchars($message, ENT_QUOTES, 'UTF-8')
        . '</p><p><a href="/postmail.html">お問い合わせフォームへ戻る</a></p></html>';
    exit;
}

// Keep counters outside the public document root and lock reads and writes together.
function reserveMailSlot($ip, $email) {
    $directory = sys_get_temp_dir() . '/be-intl-mail-' . hash('sha256', __DIR__);
    if (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) {
        return null;
    }
    $file = @fopen($directory . '/limits.json', 'c+b');
    if ($file === false) {
        return null;
    }
    try {
        if (!flock($file, LOCK_EX)) {
            return null;
        }
        $window = intdiv(time(), 600);
        $raw = stream_get_contents($file);
        $state = $raw === '' ? [] : json_decode($raw, true);
        if (($state['window'] ?? null) !== $window) {
            $state = ['window' => $window, 'total' => 0, 'clients' => [], 'recipients' => []];
        }
        $client = hash('sha256', $ip);
        $recipient = hash('sha256', strtolower($email));
        $count = $state['clients'][$client] ?? 0;
        $recipient_count = $state['recipients'][$recipient] ?? 0;
        if ($count >= 5 || $recipient_count >= 3 || $state['total'] >= 60) {
            return false;
        }
        $state['clients'][$client] = $count + 1;
        $state['recipients'][$recipient] = $recipient_count + 1;
        $state['total']++;
        $encoded = json_encode($state);
        rewind($file);
        if (!ftruncate($file, 0) || fwrite($file, $encoded) !== strlen($encoded) || !fflush($file)) {
            return null;
        }
        return true;
    } finally {
        fclose($file);
    }
}

$fields = [
    '留学資料' => ['留学資料希望', 20, false],
    'name' => ['お名前', 100, true],
    'お客様属性' => ['お客様属性', 20, false],
    '郵便番号' => ['郵便番号', 8, false],
    'ご住所１' => ['都道府県', 20, false],
    'ご住所２' => ['ご住所２', 500, false],
    'お電話番号' => ['お電話番号', 100, false],
    'email' => ['E-mail', 60, true],
    'お問合わせ内容' => ['お問合わせ内容', 4000, false],
];

if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 65536) {
    formError(413, '送信内容が長すぎます。');
}

// --- スパム対策 ---
// 次のどれかに当たる送信は、メールも自動返信も送らずに捨てる。
//   1. js_token がない・形が違う（ページを開かずに直接 POST するボット）
//   2. 表示から 3 秒未満で送信された
//   3. おとり欄 website に値が入っている
// ボットに弾いたことを悟らせないため、エラーは出さず完了ページへ移る。
// 完了ページには sent=1 を付けないので、GA4 の generate_lead は送られない。
$js_token = $_POST['js_token'] ?? '';
$honeypot = $_POST['website'] ?? '';
$is_spam = !is_string($js_token)
    || !preg_match('/^bei1-(\d{1,9})$/', $js_token, $token_match)
    || (int) $token_match[1] < 3
    || !is_string($honeypot)
    || trim($honeypot) !== '';
if ($is_spam) {
    ob_end_clean();
    header('Location: /thanks.html', true, 302);
    exit;
}

$data = [];
foreach ($fields as $field => [$label, $maximum, $required]) {
    $value = $_POST[$field] ?? '';
    if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') ||
        mb_strlen($value, 'UTF-8') > $maximum ||
        (in_array($field, ['name', 'email'], true) && preg_match('/[\x00-\x1f\x7f]/', $value))) {
        formError(400, "「{$label}」の入力内容をご確認ください。");
    }
    $data[$field] = trim($value);
    if ($required && $data[$field] === '') {
        formError(400, "「{$label}」は必須項目です。");
    }
}

// 住所は、資料を「希望する」場合のみ必須（資料の郵送先に必要なため）
if ($data['留学資料'] === '希望する') {
    foreach (['郵便番号' => '郵便番号', 'ご住所１' => '都道府県', 'ご住所２' => 'ご住所２'] as $field => $label) {
        if ($data[$field] === '') {
            formError(400, "「{$label}」は必須項目です。");
        }
    }
}

if (!filter_var($data['email'], FILTER_VALIDATE_EMAIL)) {
    formError(400, 'E-mailアドレスの形式が正しくありません。');
}

$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$slot = reserveMailSlot($ip, $data['email']);
if ($slot === null) {
    formError(503, '現在フォームを利用できません。時間をおいて再度お試しください。');
}
if (!$slot) {
    header('Retry-After: ' . (600 - time() % 600));
    formError(429, '送信回数の上限に達しました。時間をおいて再度お試しください。');
}

$body = "資料請求・お問い合わせがありました。\n\n";
$body .= "--------------------------------------------------\n";
foreach ($data as $field => $value) {
    if ($value !== '') {
        $body .= "【 {$field} 】 {$value}\n";
    }
}
$body .= "--------------------------------------------------\n\n";
$body .= "送信日時: " . date("Y/m/d H:i:s") . "\n";
$body .= "送信元IP: " . $ip . "\n";

// 管理者へのメール送信
$user_name = $data['name'];
$user_email = $data['email'];
$subject = $subject_prefix . $user_name;

// 送信元(From)はサーバーのドメインに合わせるのが一般的（なりすまし判定回避）
// 返信先(Reply-To)にユーザーのアドレスを設定
$from_email = 'info@be-intl.com';
$headers = 'From: ' . mb_encode_mimeheader('Beインターナショナル', 'UTF-8', 'B') . " <{$from_email}>\r\n";
$headers .= "MIME-Version: 1.0\r\n";
$headers .= "Content-Type: text/plain; charset=UTF-8\r\n";
$headers .= "Content-Transfer-Encoding: 8bit\r\n";
$admin_headers = $headers . "Reply-To: {$user_email}\r\n";

$result = mb_send_mail($to, $subject, $body, $admin_headers);

// 自動返信
if ($result) {
    $reply_subject = "【Beインターナショナル】資料請求・お問い合わせを承りました";
    $reply_body = "この度は、資料請求・お問い合わせをいただき、誠にありがとうございます。\n";
    $reply_body .= "\n資料をご希望の方には、お送りさせていただきます。\n";
    $reply_body .= "\nお問い合わせの場合は、確認でき次第に返信させていただきます。\n";
    $reply_body .= "\n３日間経っても何も連絡がなかった場合は、何らかの理由でメールが送信されなかった可能性があります。その際には、再度送信いただきますよう、よろしくお願い致します。\n";
    $reply_body .= "\n ♪お知らせ♪

スリランカでは、４月中旬が本当のお正月になります。
ホームステイ先のホストファミリーは、親戚や友人宅の訪問や来客が相次ぎ、
日本人のお客様の対応が難しくなります。

その為、毎年４月１０日～２０日付近の、ホームステイの新たな受入れと、
レッスンはお休みさせていただいております。

その為、大変恐れ入りますが、４月にご参加をご検討の場合は、
・４月上旬から３週間以上のご参加
・４月２２日以降からのご参加
の場合のみ受付させていただきます。

４月上旬までにホームステイを開始したお客様は、お正月期間も引き続き
ホームステイしていただきますので、スリランカのお正月を是非ご体験くださ
い。
ただし、この期間はレッスンはお休みになります。

年末年始（１月１日前後）も通常通り、ホームステイおよびレッスンは行って
おりますので、お気軽にご参加ください。


◆◆・・・・・・・・・・・・・・・・・・・・・・・・・・・・・・・・・・・
スリランカ,ネパールで英語を学ぶプログラム
Beインターナショナル
逢坂光子（おうさかみつこ）
osaka@be-intl.com
https://be-intl.com
東京都渋谷区幡ヶ谷1-23-19
サンハイムミヤタ2F 〒151-0072
TEL:03-6770-6191

";
    
    mb_send_mail($user_email, $reply_subject, $reply_body, $headers);
}

if ($result) {
    ob_end_clean();
    if (!headers_sent()) {
        header("Location: " . $thanks_page, true, 302);
        exit;
    }
    $thanks_href = htmlspecialchars($thanks_page, ENT_QUOTES, 'UTF-8');
    $thanks_js = json_encode($thanks_page, JSON_UNESCAPED_SLASHES);
    echo '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">';
    echo '<meta http-equiv="refresh" content="0;url=' . $thanks_href . '">';
    echo '<script>location.replace(' . $thanks_js . ');</script>';
    echo '</head><body><p><a href="' . $thanks_href . '">送信完了ページへ進む</a></p></body></html>';
    exit;
}

formError(503, "メールの送信に失敗しました。時間をおいて再度お試しください。");
