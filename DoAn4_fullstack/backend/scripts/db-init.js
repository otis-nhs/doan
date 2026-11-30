import 'dotenv/config';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const dbName=process.env.DB_NAME || 'doan4_shop_v2';
if(!/^[A-Za-z0-9_]{1,64}$/.test(dbName)) throw new Error('DB_NAME phải chỉ gồm chữ, số, dấu _');
const conf={host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD||'',multipleStatements:true,decimalNumbers:true,...(process.env.DB_SSL==='true'?{ssl:{minVersion:'TLSv1.2',rejectUnauthorized:true}}:{})};
const connection=await mysql.createConnection(conf);
try {
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  await connection.changeUser({database:dbName});
  const sql=await fs.readFile(fileURLToPath(new URL('../sql/schema_full_v2.sql',import.meta.url)),'utf8');
  await connection.query(sql);
  console.log(`✅ Đã đảm bảo cấu trúc database ${dbName} và tạo các vai trò/quyền.`);
  console.log('Lưu ý: CREATE TABLE IF NOT EXISTS không sửa các bảng có cấu trúc cũ. Chạy npm run db:check để kiểm tra.');
} finally {await connection.end();}
