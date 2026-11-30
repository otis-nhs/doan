import 'dotenv/config'
import mysql from 'mysql2/promise'
export const pool = mysql.createPool({
 host:process.env.DB_HOST||'127.0.0.1', port:Number(process.env.DB_PORT||3306),
 user:process.env.DB_USER||'root', password:process.env.DB_PASSWORD||'',
 database:process.env.DB_NAME||'doan4_shop', waitForConnections:true,
 connectionLimit:10, ...(process.env.DB_SSL==='true'?{ssl:{minVersion:'TLSv1.2',rejectUnauthorized:true}}:{}), decimalNumbers:true, timezone:'Z'
})
