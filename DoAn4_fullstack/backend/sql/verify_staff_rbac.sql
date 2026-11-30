USE doan4_shop_v2;
SELECT 'users' AS bang, COUNT(*) AS so_dong FROM users
UNION ALL SELECT 'roles', COUNT(*) FROM roles
UNION ALL SELECT 'permissions', COUNT(*) FROM permissions
UNION ALL SELECT 'user_roles', COUNT(*) FROM user_roles
UNION ALL SELECT 'role_permissions', COUNT(*) FROM role_permissions
UNION ALL SELECT 'staff_profiles', COUNT(*) FROM staff_profiles;
SELECT r.code AS vai_tro, p.code AS quyen FROM roles r
JOIN role_permissions rp ON rp.role_id=r.id
JOIN permissions p ON p.id=rp.permission_id
WHERE r.code='staff' ORDER BY p.code;
