import 'dotenv/config';
import mysql from 'mysql2/promise';
const database=process.env.DB_NAME||'doan4_shop_v2';
const conn=await mysql.createConnection({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD||'',database,decimalNumbers:true,...(process.env.DB_SSL==='true'?{ssl:{minVersion:'TLSv1.2',rejectUnauthorized:true}}:{})});
const expected={
 users:['id','name','email','password_hash','role','locked'],roles:['id','code'],permissions:['id','code'],user_roles:['user_id','role_id'],role_permissions:['role_id','permission_id'],staff_profiles:['user_id','employee_code','department','position_title','hired_at'],products:['id','name','category','price','old_price','stock','tag','image','description','rating'],orders:['id','user_id','code','customer','phone','address','method','subtotal','shipping_fee','total','status','created_at'],order_items:['id','order_id','product_id','name','image','size','quantity','unit_price'],payments:['id','order_id','amount','method','status','provider','paid_at'],reviews:['id','product_id','user_id','stars','content','created_at'],audit_logs:['id','actor_user_id','action','entity_type','entity_id','details'],categories:['id'],product_images:['id'],addresses:['id'],carts:['id'],cart_items:['id'],inventory_movements:['id']};
let bad=false;
try {
  console.log(`Database: ${database}`);
  const [rows]=await conn.execute('SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=?',[database]);
  const byTable=new Map();
  for(const r of rows){if(!byTable.has(r.TABLE_NAME))byTable.set(r.TABLE_NAME,new Set());byTable.get(r.TABLE_NAME).add(r.COLUMN_NAME);}
  for(const [table,fields] of Object.entries(expected)){
    const missing=fields.filter(x=>!byTable.get(table)?.has(x));
    if(missing.length){bad=true;console.log(`❌ ${table}: thiếu ${missing.join(', ')}`)}
    else console.log(`✅ ${table}`);
  }
  const [cols]=await conn.execute("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='orders' AND COLUMN_NAME='method'",[database]);
  if(!cols[0]?.COLUMN_TYPE.includes('bank_transfer')){bad=true;console.log('❌ orders.method chưa hỗ trợ bank_transfer');}
  if(!bad){const [[r]]=await conn.query('SELECT COUNT(*) AS total FROM products');console.log(`✅ Đầy đủ cấu trúc chính. Số sản phẩm: ${r.total}`)}
}finally{await conn.end()}
if(bad){console.error('Database chưa tương thích. Hãy sao lưu và cập nhật bảng cũ; db:init không tự thay đổi bảng hiện có.');process.exitCode=1}
