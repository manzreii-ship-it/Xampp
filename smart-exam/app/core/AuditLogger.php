<?php
declare(strict_types=1);

class AuditLogger
{
    public static function log(
        PDO $pdo,
        ?int $userId,
        ?string $username,
        ?string $roleCode,
        string $actionType,
        ?string $targetEntity = null,
        string|int|null $targetId = null,
        ?string $details = null
    ): void {
        $stmt = $pdo->prepare(
            'INSERT INTO audit_logs (user_id, username, role_code, action_type, target_entity, target_id, details, ip_address)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $userId,
            $username,
            $roleCode,
            $actionType,
            $targetEntity,
            $targetId !== null ? (string)$targetId : null,
            $details,
            Security::clientIp(),
        ]);
    }
}
