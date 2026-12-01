import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { pool } from './db.js'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.includes('REPLACE_')) {
 console.error('Hãy đặt JWT_SECRET ngẫu nhiên dài ít nhất 32 ký tự trong backend/.env'); process.exit(1)
}
const app=express()
app.disable('x-powered-by')
app.use(cors({origin:(process.env.FRONTEND_ORIGIN||'http://localhost:5173').split(',').map(s=>s.trim())}))
const jsonSmall=express.json({limit:'64kb'})
app.use((req,res,next)=>req.path==='/api/admin/upload'?next():jsonSmall(req,res,next))
const uploadDir=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','uploads')
fs.mkdirSync(uploadDir,{recursive:true})
app.use('/uploads',express.static(uploadDir,{maxAge:'7d',setHeaders:r=>r.setHeader('X-Content-Type-Options','nosniff')}))
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next)
const fail=(res,code,msg)=>res.status(code).json({error:msg})
const cleanUser=u=>({id:u.id,name:u.name,email:u.email,role:u.role,locked:!!u.locked})
const auth=wrap(async(req,res,next)=>{
 const token=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]
 if(!token) return fail(res,401,'Vui lòng đăng nhập')
 let payload
 try{payload=jwt.verify(token,process.env.JWT_SECRET,{algorithms:['HS256']})}catch{return fail(res,401,'Phiên đăng nhập hết hạn')}
 const [[u]]=await pool.query('SELECT id,name,email,role,locked FROM users WHERE id=?',[payload.sub])
 if(!u||u.locked)return fail(res,401,'Tài khoản không còn khả dụng')
 req.user=u;next()
})
const admin=(req,res,next)=>req.user.role==='admin'?next():fail(res,403,'Không có quyền quản trị')
// Phân quyền RBAC đọc từ MySQL trên mỗi request, không tin role ở client/JWT.
const permit=code=>wrap(async(req,res,next)=>{
 if(req.user.role==='admin')return next()
 const [[r]]=await pool.execute(`SELECT 1 AS allowed FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id JOIN role_permissions rp ON rp.role_id=ro.id JOIN permissions p ON p.id=rp.permission_id WHERE ur.user_id=? AND p.code=? LIMIT 1`,[req.user.id,code])
 if(!r)return fail(res,403,'Bạn không có quyền: '+code)
 next()
})

const tokenFor=u=>jwt.sign({},process.env.JWT_SECRET,{algorithm:'HS256',subject:String(u.id),expiresIn:'12h'})
const validEmail=s=>typeof s==='string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length<=190
const validProduct=p=> typeof p?.name==='string'&&p.name.trim().length>0&&p.name.length<=200 && ['Thời trang nam','Thời trang nữ'].includes(p?.category)&&Number.isSafeInteger(Number(p.price))&&Number(p.price)>0&&Number.isSafeInteger(Number(p.stock))&&Number(p.stock)>=0&&Number.isSafeInteger(Number(p.oldPrice||0))&&Number(p.oldPrice||0)>=0
const productSelect='SELECT p.id,p.name,p.category,p.price,p.old_price AS oldPrice,p.stock,p.tag,p.image,p.description AS `desc`,COALESCE(ROUND(rv.avg_rating,1),0) AS rating FROM products p LEFT JOIN (SELECT product_id,AVG(stars) AS avg_rating FROM reviews GROUP BY product_id) rv ON rv.product_id=p.id'
const orderSelect='SELECT o.id,o.code,u.email,o.customer,o.phone,o.address,o.method,o.subtotal,o.shipping_fee AS shippingFee,o.total,o.status,o.created_at AS date,py.status AS paymentStatus FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN (SELECT order_id,MAX(id) AS max_id FROM payments GROUP BY order_id) lp ON lp.order_id=o.id LEFT JOIN payments py ON py.id=lp.max_id'
async function withItems(orders){
 if(!orders.length)return []
 const ids=orders.map(o=>o.id)
 const [items]=await pool.query(`SELECT id AS line_id,order_id,product_id AS id,name,image,size,quantity AS qty,unit_price AS price FROM order_items WHERE order_id IN (${ids.map(()=>'?').join(',')})`,ids)
 return orders.map(o=>({...o,items:items.filter(i=>i.order_id===o.id).map(({order_id,...v})=>v)}))
}
app.get('/api/health',wrap(async(req,res)=>{await pool.query('SELECT 1');res.json({ok:true})}))

// Danh mục địa chỉ Việt Nam theo mô hình 2 cấp sau 07/2025.
// Chỉ gọi nhà cung cấp cố định; cache trong RAM để giảm tải API cộng đồng.
const VN_API='https://provinces.open-api.vn/api/v2'
const locationCache=new Map()
async function getVietnamLocations(path){
 const existing=locationCache.get(path)
 if(existing && existing.expires>Date.now())return existing.data
 const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),8000)
 try{
  const response=await fetch(`${VN_API}${path}`,{signal:ctl.signal,headers:{Accept:'application/json'}})
  if(!response.ok)throw new Error(`API địa chỉ trả HTTP ${response.status}`)
  const data=await response.json()
  locationCache.set(path,{data,expires:Date.now()+24*60*60*1000})
  return data
 }finally{clearTimeout(timeout)}
}
const locName=x=>typeof x?.name==='string'?x.name.trim():''
app.get('/api/locations/provinces',wrap(async(req,res)=>{
 const data=await getVietnamLocations('/p/')
 res.json(data.map(({code,name})=>({code,name})))
}))
app.get('/api/locations/provinces/:code/wards',wrap(async(req,res)=>{
 const code=Number(req.params.code)
 if(!Number.isInteger(code)||code<1||code>999)return fail(res,400,'Mã tỉnh không hợp lệ')
 const data=await getVietnamLocations(`/p/${code}?depth=2`)
 if(!data?.wards || !Array.isArray(data.wards))return fail(res,502,'Không tải được danh sách phường/xã')
 res.json(data.wards.map(({code,name})=>({code,name})))
}))
const shippingFor=subtotal=>subtotal>499000?0:30000
app.get('/api/shipping/policy',(req,res)=>res.json({baseFee:30000,freeAbove:499000,currency:'VND',rule:'subtotal > 499000'}))

const authLimiter=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-7',legacyHeaders:false})
app.post('/api/auth/register',authLimiter,wrap(async(req,res)=>{
 const {name,password}=req.body||{},email=String(req.body?.email||'').trim().toLowerCase()
 if(!validEmail(email)||typeof name!=='string'||name.trim().length<2||name.length>120||typeof password!=='string'||password.length<8||password.length>72)return fail(res,400,'Thông tin đăng ký không hợp lệ (mật khẩu từ 8 ký tự)')
 const hash=await bcrypt.hash(password,12)
 try{
 const [r]=await pool.execute('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)',[name.trim(),email,hash])
 await pool.execute(`INSERT INTO user_roles (user_id,role_id) SELECT ?,id FROM roles WHERE code='customer'`,[r.insertId])
 const user={id:r.insertId,name:name.trim(),email,role:'customer',locked:false}
 res.status(201).json({user,token:tokenFor(user)})
 }catch(e){if(e.code==='ER_DUP_ENTRY')return fail(res,409,'Email đã được đăng ký');throw e}
}))
app.post('/api/auth/login',authLimiter,wrap(async(req,res)=>{
 const email=String(req.body?.email||'').trim().toLowerCase(),password=req.body?.password
 if(!email||email.length>190||typeof password!=='string')return fail(res,400,'Tài khoản hoặc mật khẩu không hợp lệ')
 const [[u]]=await pool.execute('SELECT * FROM users WHERE email=?',[email])
 if(!u||!(await bcrypt.compare(password,u.password_hash)))return fail(res,401,'Tài khoản hoặc mật khẩu không đúng')
 if(u.locked)return fail(res,403,'Tài khoản đã bị khóa')
 res.json({user:cleanUser(u),token:tokenFor(u)})
}))
app.get('/api/auth/me',auth,wrap(async(req,res)=>res.json({user:cleanUser(req.user)})))
app.get('/api/products',wrap(async(req,res)=>{const [rows]=await pool.query(`${productSelect} ORDER BY p.id DESC`);res.json(rows)}))
app.get('/api/reviews',wrap(async(req,res)=>{
 const [rows]=await pool.query('SELECT r.id,r.product_id AS productId,u.name,u.email,r.stars,r.content AS text,r.created_at AS date FROM reviews r JOIN users u ON u.id=r.user_id ORDER BY r.id DESC')
 res.json(rows)
}))
app.post('/api/reviews',auth,wrap(async(req,res)=>{
 const {productId,text,stars}=req.body||{}
 const pid=Number(productId)
 if(!Number.isSafeInteger(pid)||typeof text!=='string'||!text.trim()||text.length>1500||!Number.isInteger(Number(stars))||stars<1||stars>5)return fail(res,400,'Đánh giá không hợp lệ')
 const [[p]]=await pool.execute('SELECT id FROM products WHERE id=?',[pid]);if(!p)return fail(res,404,'Không tìm thấy sản phẩm')
 const [[delivered]]=await pool.execute(`SELECT 1 AS ok FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.user_id=? AND oi.product_id=? AND o.status='Đã giao' LIMIT 1`,[req.user.id,pid])
 if(!delivered)return fail(res,403,'Chỉ người đã mua và nhận hàng thành công mới được đánh giá sản phẩm này')
 try{
  await pool.execute('INSERT INTO reviews(product_id,user_id,stars,content) VALUES(?,?,?,?)',[pid,req.user.id,stars,text.trim()])
  await pool.execute('UPDATE products SET rating=COALESCE((SELECT ROUND(AVG(stars),1) FROM reviews WHERE product_id=?),0) WHERE id=?',[pid,pid])
  res.status(201).json({ok:true})
 }catch(e){if(e.code==='ER_DUP_ENTRY')return fail(res,409,'Bạn đã đánh giá sản phẩm này');throw e}
}))

// VietQR Quick Link: số tiền & nội dung do SERVER tạo từ đơn đã lưu.
const bankSettings=()=>({bankId:String(process.env.BANK_BIN||'').trim(),accountNo:String(process.env.BANK_ACCOUNT_NO||'').trim(),accountName:String(process.env.BANK_ACCOUNT_NAME||'').trim()})
function qrFor(order){
 const b=bankSettings()
 if(!/^\d{6}$/.test(b.bankId)||!/^\d{6,19}$/.test(b.accountNo)||!b.accountName||b.accountName.length>80) return null
 const amount=Number(order.total)
 if(!Number.isSafeInteger(amount)||amount<=0)return null
 const info=String(order.code).replace(/[^A-Za-z0-9]/g,'').slice(0,25)
 const qrUrl=`https://img.vietqr.io/image/${b.bankId}-${b.accountNo}-compact2.png?${new URLSearchParams({amount:String(amount),addInfo:info,accountName:b.accountName}).toString()}`
 return {qrUrl,bankId:b.bankId,accountNo:b.accountNo,accountName:b.accountName,amount,transferContent:info}
}
app.get('/api/orders/:id/payment',auth,wrap(async(req,res)=>{
 const id=Number(req.params.id)
 if(!Number.isSafeInteger(id)||id<1)return fail(res,400,'Mã đơn hàng không hợp lệ')
 const [[o]]=await pool.execute(`SELECT o.id,o.code,o.total,o.method,o.status,py.status AS paymentStatus FROM orders o LEFT JOIN (SELECT order_id,MAX(id) AS max_id FROM payments GROUP BY order_id) lp ON lp.order_id=o.id LEFT JOIN payments py ON py.id=lp.max_id WHERE o.id=? AND o.user_id=?`,[id,req.user.id])
 if(!o)return fail(res,404,'Không tìm thấy đơn hàng')
 if(o.method!=='bank_transfer')return fail(res,400,'Đơn không thanh toán chuyển khoản')
 res.json({code:o.code,orderId:o.id,orderStatus:o.status,paymentStatus:o.paymentStatus||'pending',payment:o.status==='Đã hủy'||o.paymentStatus==='paid'?null:qrFor(o)})
}))
app.get('/api/orders/mine',auth,wrap(async(req,res)=>{
 const [orders]=await pool.execute(`${orderSelect} WHERE o.user_id=? ORDER BY o.id DESC`,[req.user.id]);res.json(await withItems(orders))
}))
// Khách tự hủy đơn: chỉ khi đơn của chính mình, đang "Chờ xác nhận" và chưa được xác nhận thanh toán. Hoàn lại tồn kho.
app.post('/api/orders/:id/cancel',auth,wrap(async(req,res)=>{
  const id=Number(req.params.id)
  if(!Number.isSafeInteger(id)||id<1)return fail(res,400,'Mã đơn hàng không hợp lệ')
  const c=await pool.getConnection()
  try{
   await c.beginTransaction()
   const [[o]]=await c.execute('SELECT status FROM orders WHERE id=? AND user_id=? FOR UPDATE',[id,req.user.id])
   if(!o){await c.rollback();return fail(res,404,'Không tìm thấy đơn hàng')}
   if(o.status!=='Chờ xác nhận'){await c.rollback();return fail(res,409,'Chỉ hủy được đơn đang chờ xác nhận')}
   const [[py]]=await c.execute('SELECT status FROM payments WHERE order_id=? ORDER BY id DESC LIMIT 1',[id])
   if(py?.status==='paid'){await c.rollback();return fail(res,409,'Đơn đã thanh toán, vui lòng liên hệ cửa hàng để được hoàn tiền')}
   const [items]=await c.execute('SELECT product_id,quantity FROM order_items WHERE order_id=?',[id])
   for(const i of items)if(i.product_id)await c.execute('UPDATE products SET stock=stock+? WHERE id=?',[i.quantity,i.product_id])
   await c.execute("UPDATE orders SET status='Đã hủy' WHERE id=?",[id])
   await c.commit();res.json({ok:true})
  }catch(e){await c.rollback();throw e}finally{c.release()}
}))
app.post('/api/orders',auth,wrap(async(req,res)=>{
 const {customer,phone,address,method,items,provinceCode,wardCode}=req.body||{}
 if(typeof customer!=='string'||!customer.trim()||customer.length>120||typeof phone!=='string'|| !/^[0-9+\s().-]{9,16}$/.test(phone)||typeof address!=='string'||!address.trim()||address.length>500||!['COD','bank_transfer'].includes(method)||!Array.isArray(items)||items.length<1||items.length>50)return fail(res,400,'Thông tin đơn hàng không hợp lệ.')
 // Kiểm tra mã địa chỉ do client gửi, không tin tên địa phương từ trình duyệt.
 const pc=Number(provinceCode),wc=Number(wardCode)
 if(!Number.isInteger(pc)||!Number.isInteger(wc)||pc<1||wc<1)return fail(res,400,'Vui lòng chọn tỉnh/thành và phường/xã')
 let canonicalAddress
 try{
  const ps=await getVietnamLocations('/p/')
  const province=ps.find(x=>x.code===pc)
  if(!province)return fail(res,400,'Tỉnh/thành không tồn tại')
  const wd=await getVietnamLocations(`/p/${pc}?depth=2`)
  const ward=wd.wards?.find(x=>x.code===wc)
  if(!ward)return fail(res,400,'Phường/xã không thuộc tỉnh/thành đã chọn')
  canonicalAddress=`${address.trim()}, ${locName(ward)}, ${locName(province)}`
  if(canonicalAddress.length>500)return fail(res,400,'Địa chỉ quá dài')
 }catch(e){if(e.status)throw e;return fail(res,503,'Tạm thời không kiểm tra được địa chỉ Việt Nam, vui lòng thử lại')}
 if(method==='bank_transfer'&&!qrFor({code:'MD00000000',total:1000}))return fail(res,503,'Cửa hàng chưa cấu hình tài khoản ngân hàng nhận chuyển khoản')
 const consolidated=new Map()
 for(const i of items){const id=Number(i.id),qty=Number(i.qty),size=i.size
  if(!Number.isSafeInteger(id)||id<=0||!Number.isSafeInteger(qty)||qty<1||qty>100||!['S','M','L','XL','XXL'].includes(size))return fail(res,400,'Sản phẩm, size hoặc số lượng không hợp lệ')
  const k=`${id}:${size}`;consolidated.set(k,{id,size,qty:(consolidated.get(k)?.qty||0)+qty})
 }
 const all=[...consolidated.values()]
 const c=await pool.getConnection()
 try{
 await c.beginTransaction()
 const products=new Map()
 for(const id of [...new Set(all.map(i=>i.id))].sort((a,b)=>a-b)){
  const [[p]]=await c.execute('SELECT id,name,image,price,stock FROM products WHERE id=? FOR UPDATE',[id])
  if(!p)throw Object.assign(new Error('Sản phẩm không tồn tại'),{status:400})
  products.set(id,p)
 }
 const totals=new Map()
 for(const i of all)totals.set(i.id,(totals.get(i.id)||0)+i.qty)
 for(const [id,qty] of totals){if(qty>products.get(id).stock)throw Object.assign(new Error(`Sản phẩm ${products.get(id).name} không đủ hàng`),{status:409})}
 const subtotal=all.reduce((s,i)=>s+Number(products.get(i.id).price)*i.qty,0)
 const shippingFee=shippingFor(subtotal)
 const total=subtotal+shippingFee
 if(!Number.isSafeInteger(total)||total<=0)throw Object.assign(new Error('Tổng tiền không hợp lệ'),{status:400})
 const [r]=await c.execute('INSERT INTO orders(user_id,code,customer,phone,address,method,subtotal,shipping_fee,total) VALUES(?,NULL,?,?,?,?,?,?,?)',[req.user.id,customer.trim(),phone,canonicalAddress,method,subtotal,shippingFee,total])
 const code='MD'+String(r.insertId).padStart(8,'0');await c.execute('UPDATE orders SET code=? WHERE id=?',[code,r.insertId])
 if(method==='bank_transfer')await c.execute("INSERT INTO payments(order_id,amount,method,status,provider) VALUES(?,?,'bank_transfer','pending','vietqr_manual')",[r.insertId,total])
 for(const i of all){const p=products.get(i.id);await c.execute('INSERT INTO order_items(order_id,product_id,name,image,size,quantity,unit_price) VALUES(?,?,?,?,?,?,?)',[r.insertId,p.id,p.name,p.image,i.size,i.qty,p.price])}
 for(const [id,qty] of totals)await c.execute('UPDATE products SET stock=stock-? WHERE id=?',[qty,id])
 await c.commit()
 emitOrderEvent({type:'new_order',id:r.insertId,code,customer:customer.trim(),total,method})
 res.status(201).json({id:r.insertId,code,subtotal,shippingFee,total,status:'Chờ xác nhận',method,paymentStatus:method==='bank_transfer'?'pending':null,payment:method==='bank_transfer'?qrFor({code,total}):null})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))
app.get('/api/admin/users',auth,admin,wrap(async(req,res)=>{const [rows]=await pool.query('SELECT id,name,email,role,locked FROM users ORDER BY id DESC');res.json(rows.map(cleanUser))}))
app.post('/api/admin/users/:id/reset-password',auth,admin,wrap(async(req,res)=>{
  const id=Number(req.params.id)
  if(!Number.isSafeInteger(id)||id<=0)return fail(res,400,'Yêu cầu không hợp lệ')
  const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';let pw='';for(const b of crypto.randomBytes(10))pw+=chars[b%chars.length];pw+='@7'
  const hash=await bcrypt.hash(pw,12)
  const [r]=await pool.execute('UPDATE users SET password_hash=? WHERE id=? AND role=\'customer\'',[hash,id]);if(!r.affectedRows)return fail(res,404,'Chỉ có thể cấp lại mật khẩu cho khách hàng')
  await pool.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)',[req.user.id,'customer.password_reset','users',id,'{}']);res.json({password:pw})
}))
app.patch('/api/admin/users/:id/lock',auth,admin,wrap(async(req,res)=>{
 const id=Number(req.params.id),locked=req.body?.locked
 if(!Number.isSafeInteger(id)||typeof locked!=='boolean'||id===req.user.id)return fail(res,400,'Yêu cầu không hợp lệ')
 const [r]=await pool.execute('UPDATE users SET locked=? WHERE id=? AND role<>\'admin\'',[locked,id]);if(!r.affectedRows)return fail(res,404,'Không thể cập nhật tài khoản');res.json({ok:true})
}))
// Tải ảnh sản phẩm từ máy tính: nhận data URL base64, lưu vào backend/uploads, trả về đường dẫn /uploads/...
app.post('/api/admin/upload',express.json({limit:'8mb'}),auth,permit('products.manage'),wrap(async(req,res)=>{
  const m=/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.data||''))
  if(!m)return fail(res,400,'Ảnh không hợp lệ (chỉ PNG, JPG, WEBP, GIF)')
  const buf=Buffer.from(m[2],'base64')
  if(!buf.length||buf.length>5*1024*1024)return fail(res,400,'Ảnh tối đa 5MB')
  const ext={png:'png',jpeg:'jpg',webp:'webp',gif:'gif'}[m[1]]
  const name=crypto.randomBytes(12).toString('hex')+'.'+ext
  await fs.promises.writeFile(path.join(uploadDir,name),buf)
  res.status(201).json({url:'/uploads/'+name})
}))
app.post('/api/admin/products',auth,permit('products.manage'),wrap(async(req,res)=>{
 const p=req.body;if(!validProduct(p))return fail(res,400,'Thông tin sản phẩm không hợp lệ')
 const [r]=await pool.execute('INSERT INTO products(name,category,price,old_price,stock,tag,image,description,rating) VALUES(?,?,?,?,?,?,?,?,?)',[p.name.trim(),p.category,Number(p.price),Number(p.oldPrice||0),Number(p.stock),String(p.tag||'').slice(0,60),String(p.image||''),String(p.desc||''),0])
 res.status(201).json({id:r.insertId})
}))
app.put('/api/admin/products/:id',auth,permit('products.manage'),wrap(async(req,res)=>{
 const p=req.body;if(!validProduct(p))return fail(res,400,'Thông tin sản phẩm không hợp lệ')
 const [r]=await pool.execute('UPDATE products SET name=?,category=?,price=?,old_price=?,stock=?,tag=?,image=?,description=? WHERE id=?',[p.name.trim(),p.category,Number(p.price),Number(p.oldPrice||0),Number(p.stock),String(p.tag||'').slice(0,60),String(p.image||''),String(p.desc||''),req.params.id]);if(!r.affectedRows)return fail(res,404,'Không tìm thấy sản phẩm');res.json({ok:true})
}))
app.delete('/api/admin/products/:id',auth,permit('products.manage'),wrap(async(req,res)=>{
 const id=Number(req.params.id)
 if(!Number.isSafeInteger(id)||id<=0)return fail(res,400,'Mã sản phẩm không hợp lệ')
 const c=await pool.getConnection()
 try{
  await c.beginTransaction()
  await c.execute('UPDATE order_items SET product_id=NULL WHERE product_id=?',[id])
  await c.execute('DELETE FROM inventory_movements WHERE product_id=?',[id])
  await c.execute('DELETE FROM reviews WHERE product_id=?',[id])
  await c.execute('DELETE FROM cart_items WHERE product_id=?',[id])
  await c.execute('DELETE FROM product_images WHERE product_id=?',[id])
  const [r]=await c.execute('DELETE FROM products WHERE id=?',[id])
  if(!r.affectedRows){await c.rollback();return fail(res,404,'Không tìm thấy sản phẩm')}
  await c.commit();res.json({ok:true})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))
const orderClients=new Set()
function emitOrderEvent(data){
 const msg=`data: ${JSON.stringify(data)}\n\n`
 for(const client of orderClients){try{client.write(msg)}catch{orderClients.delete(client)}}
}
app.get('/api/admin/orders/stream',wrap(async(req,res)=>{
 const token=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]||String(req.query.token||'')
 if(!token)return fail(res,401,'Vui lòng đăng nhập')
 let payload;try{payload=jwt.verify(token,process.env.JWT_SECRET,{algorithms:['HS256']})}catch{return fail(res,401,'Phiên đăng nhập hết hạn')}
 const [[u]]=await pool.query('SELECT id,role,locked FROM users WHERE id=?',[payload.sub])
 if(!u||u.locked)return fail(res,401,'Tài khoản không còn khả dụng')
 if(u.role!=='admin'){
  const [[r]]=await pool.execute(`SELECT 1 AS allowed FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id JOIN role_permissions rp ON rp.role_id=ro.id JOIN permissions p ON p.id=rp.permission_id WHERE ur.user_id=? AND p.code='orders.manage' LIMIT 1`,[u.id])
  if(!r)return fail(res,403,'Không có quyền quản lý đơn hàng')
 }
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform',Connection:'keep-alive','X-Accel-Buffering':'no'})
 res.write(': connected\n\n')
 orderClients.add(res)
 const hb=setInterval(()=>{try{res.write(': ping\n\n')}catch{clearInterval(hb);orderClients.delete(res)}},25000)
 req.on('close',()=>{clearInterval(hb);orderClients.delete(res)})
}))
app.get('/api/admin/orders',auth,permit('orders.manage'),wrap(async(req,res)=>{
 const [orders]=await pool.query(`${orderSelect} ORDER BY o.id DESC`);res.json(await withItems(orders))
}))
app.patch('/api/admin/orders/:id/status',auth,permit('orders.manage'),wrap(async(req,res)=>{
 const status=req.body?.status
 if(!['Chờ xác nhận','Đang giao','Đã giao','Đã hủy'].includes(status))return fail(res,400,'Trạng thái không hợp lệ')
 const c=await pool.getConnection()
 try{
 await c.beginTransaction()
 const [[o]]=await c.execute('SELECT status FROM orders WHERE id=? FOR UPDATE',[req.params.id])
 if(!o)throw Object.assign(new Error('Không thấy đơn hàng'),{status:404})
 const allowed={'Chờ xác nhận':['Đang giao','Đã hủy'],'Đang giao':['Đã giao','Đã hủy'],'Đã giao':[],'Đã hủy':[]}
 if(o.status!==status&&!allowed[o.status].includes(status))throw Object.assign(new Error('Không thể chuyển trạng thái đơn hàng như vậy'),{status:409})
 const [[payment]]=await c.execute('SELECT method,status FROM payments WHERE order_id=? ORDER BY id DESC LIMIT 1',[req.params.id])
 if(status==='Đang giao'&&payment?.method==='bank_transfer'&&payment.status!=='paid')throw Object.assign(new Error('Chưa xác nhận nhận tiền chuyển khoản; không thể giao hàng'),{status:409})
 if(status==='Đã hủy'&&payment?.status==='paid')throw Object.assign(new Error('Đơn đã thanh toán: cần xử lý hoàn tiền thủ công trước, chưa hỗ trợ hủy tự động'),{status:409})
 if(status==='Đã hủy'&&o.status!=='Đã hủy'){
  const [items]=await c.execute('SELECT product_id,quantity FROM order_items WHERE order_id=?',[req.params.id])
  for(const i of items)if(i.product_id)await c.execute('UPDATE products SET stock=stock+? WHERE id=?',[i.quantity,i.product_id])
 }
 await c.execute('UPDATE orders SET status=? WHERE id=?',[status,req.params.id]);await c.commit();res.json({ok:true})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))


// Xác nhận thanh toán CHỈ bởi quản trị/nhân viên được cấp quyền, sau khi đối soát ngân hàng thực tế.
app.patch('/api/admin/orders/:id/payment',auth,permit('payments.manage'),wrap(async(req,res)=>{
 if(req.body?.status!=='paid')return fail(res,400,'Chỉ hỗ trợ xác nhận đã nhận chuyển khoản')
 const id=Number(req.params.id)
 if(!Number.isSafeInteger(id)||id<1)return fail(res,400,'Mã đơn không hợp lệ')
 const c=await pool.getConnection()
 try{
  await c.beginTransaction()
  const [[o]]=await c.execute('SELECT id,method,status FROM orders WHERE id=? FOR UPDATE',[id])
  if(!o){await c.rollback();return fail(res,404,'Không tìm thấy đơn')}
  if(o.method!=='bank_transfer'||o.status==='Đã hủy'){await c.rollback();return fail(res,409,'Đơn không hợp lệ để xác nhận chuyển khoản')}
  const [r]=await c.execute("UPDATE payments SET status='paid',paid_at=COALESCE(paid_at,NOW()) WHERE order_id=? AND method='bank_transfer' AND status='pending'",[id])
  if(!r.affectedRows){await c.rollback();return fail(res,409,'Không có thanh toán đang chờ, hoặc đã xác nhận')}
  await c.commit();res.json({ok:true})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))

// Quản lý nhân viên: CHỈ ADMIN tạo tài khoản, đổi vai trò, khóa/mở và cấu hình quyền.
const staffFields=`SELECT u.id,u.name,u.email,u.role,u.locked,s.employee_code AS employeeCode,s.department,s.position_title AS positionTitle,s.hired_at AS hiredAt FROM users u LEFT JOIN staff_profiles s ON s.user_id=u.id WHERE u.role='staff' ORDER BY u.id DESC`
app.get('/api/admin/staff',auth,admin,wrap(async(req,res)=>{
 const [rows]=await pool.query(staffFields);res.json(rows.map(x=>({...x,locked:!!x.locked})))
}))
app.post('/api/admin/staff',auth,admin,wrap(async(req,res)=>{
 const {name,password,employeeCode,department='',positionTitle=''}=req.body||{}
 const email=String(req.body?.email||'').trim().toLowerCase()
 if(!validEmail(email)||typeof name!=='string'||name.trim().length<2||name.length>120||typeof password!=='string'||password.length<10||password.length>72||typeof employeeCode!=='string'||!/^[-_a-zA-Z0-9]{2,40}$/.test(employeeCode)||typeof department!=='string'||department.length>100||typeof positionTitle!=='string'||positionTitle.length>100)return fail(res,400,'Tên/email/mã nhân viên/mật khẩu (ít nhất 10 ký tự) không hợp lệ')
 const hash=await bcrypt.hash(password,12)
 const c=await pool.getConnection()
 try{
  await c.beginTransaction()
  const [r]=await c.execute('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',[name.trim(),email,hash,'staff'])
  await c.execute('INSERT INTO staff_profiles(user_id,employee_code,department,position_title,hired_at) VALUES(?,?,?,?,CURDATE())',[r.insertId,employeeCode,department.trim(),positionTitle.trim()])
  await c.execute(`INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='staff'`,[r.insertId])
  await c.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[req.user.id,'staff.created','users',r.insertId])
  await c.commit();res.status(201).json({id:r.insertId})
 }catch(e){await c.rollback();if(e.code==='ER_DUP_ENTRY')return fail(res,409,'Email hoặc mã nhân viên đã tồn tại');throw e}finally{c.release()}
}))
app.patch('/api/admin/staff/:id',auth,admin,wrap(async(req,res)=>{
 const id=Number(req.params.id),{name,department,positionTitle}=req.body||{}
 if(!Number.isSafeInteger(id)||id<=0||typeof name!=='string'||name.trim().length<2||name.length>120||typeof department!=='string'||department.length>100||typeof positionTitle!=='string'||positionTitle.length>100)return fail(res,400,'Thông tin không hợp lệ')
 const c=await pool.getConnection()
 try{await c.beginTransaction()
  const [r]=await c.execute(`UPDATE users SET name=? WHERE id=? AND role='staff'`,[name.trim(),id]);if(!r.affectedRows){await c.rollback();return fail(res,404,'Không tìm thấy nhân viên')}
  await c.execute('UPDATE staff_profiles SET department=?,position_title=? WHERE user_id=?',[department.trim(),positionTitle.trim(),id]);
  await c.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[req.user.id,'staff.updated','users',id])
  await c.commit();res.json({ok:true})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))
app.patch('/api/admin/staff/:id/lock',auth,admin,wrap(async(req,res)=>{
 const id=Number(req.params.id),locked=req.body?.locked
 if(!Number.isSafeInteger(id)||id<=0||typeof locked!=='boolean')return fail(res,400,'Yêu cầu không hợp lệ')
 const [r]=await pool.execute(`UPDATE users SET locked=? WHERE id=? AND role='staff'`,[locked,id])
 if(!r.affectedRows)return fail(res,404,'Không tìm thấy nhân viên')
 await pool.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)',[req.user.id,locked?'staff.locked':'staff.unlocked','users',id,JSON.stringify({locked})]);res.json({ok:true})
}))
app.post('/api/admin/staff/:id/reset-password',auth,admin,wrap(async(req,res)=>{
 const id=Number(req.params.id)
 if(!Number.isSafeInteger(id)||id<=0)return fail(res,400,'Yêu cầu không hợp lệ')
 const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';let pw='';for(const b of crypto.randomBytes(10))pw+=chars[b%chars.length];pw+='@7'
 const hash=await bcrypt.hash(pw,12)
 const [r]=await pool.execute(`UPDATE users SET password_hash=? WHERE id=? AND role='staff'`,[hash,id])
 if(!r.affectedRows)return fail(res,404,'Không tìm thấy nhân viên')
 await pool.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)',[req.user.id,'staff.password_reset','users',id,'{}'])
 res.json({password:pw})
}))
app.delete('/api/admin/staff/:id',auth,admin,wrap(async(req,res)=>{
 const id=Number(req.params.id)
 if(!Number.isSafeInteger(id)||id<=0)return fail(res,400,'Yêu cầu không hợp lệ')
 const c=await pool.getConnection()
 try{
  await c.beginTransaction()
  const [[u]]=await c.execute(`SELECT id,email FROM users WHERE id=? AND role='staff' FOR UPDATE`,[id])
  if(!u){await c.rollback();return fail(res,404,'Không tìm thấy nhân viên')}
  const [[ord]]=await c.execute('SELECT COUNT(*) AS cnt FROM orders WHERE user_id=?',[id])
  if(ord.cnt>0){
   await c.execute('DELETE FROM staff_profiles WHERE user_id=?',[id])
   await c.execute('DELETE FROM user_roles WHERE user_id=?',[id])
   await c.execute(`INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='customer'`,[id])
   await c.execute(`UPDATE users SET role='customer' WHERE id=?`,[id])
   await c.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)',[req.user.id,'staff.demoted','users',id,JSON.stringify({email:u.email,reason:'has_orders'})])
   await c.commit();return res.json({ok:true,demoted:true})
  }
  await c.execute('DELETE FROM reviews WHERE user_id=?',[id])
  await c.execute('DELETE FROM users WHERE id=?',[id])
  await c.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)',[req.user.id,'staff.deleted','users',id,JSON.stringify({email:u.email})])
  await c.commit();res.json({ok:true,demoted:false})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))
app.get('/api/admin/staff-permissions',auth,admin,wrap(async(req,res)=>{
 const [rows]=await pool.query(`SELECT p.code,p.name,(rp.role_id IS NOT NULL) AS enabled FROM permissions p LEFT JOIN role_permissions rp ON rp.permission_id=p.id AND rp.role_id=(SELECT id FROM roles WHERE code='staff') WHERE p.code IN ('products.read','products.manage','orders.manage','inventory.manage','payments.manage') ORDER BY p.code`)
 res.json(rows.map(p=>({...p,enabled:!!p.enabled})))
}))
app.put('/api/admin/staff-permissions',auth,admin,wrap(async(req,res)=>{
 const codes=req.body?.codes
 const allowed=['products.read','products.manage','orders.manage','inventory.manage','payments.manage']
 if(!Array.isArray(codes)||codes.some(v=>typeof v!=='string'||!allowed.includes(v))||new Set(codes).size!==codes.length)return fail(res,400,'Danh sách quyền không hợp lệ')
 const c=await pool.getConnection()
 try{await c.beginTransaction()
  const [[role]]=await c.execute(`SELECT id FROM roles WHERE code='staff' FOR UPDATE`)
  if(!role)throw Object.assign(new Error('Chưa tạo role staff'),{status:409})
  await c.execute('DELETE FROM role_permissions WHERE role_id=?',[role.id])
  for(const code of codes)await c.execute(`INSERT INTO role_permissions(role_id,permission_id) SELECT ?,id FROM permissions WHERE code=?`,[role.id,code])
  await c.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,details) VALUES(?,?,?,?,?)',[req.user.id,'staff.permissions_changed','roles',role.id,JSON.stringify({codes})])
  await c.commit();res.json({ok:true})
 }catch(e){await c.rollback();throw e}finally{c.release()}
}))
// Tài khoản đã đăng ký có thể được admin chuyển thành nhân viên.
app.post('/api/admin/staff/promote',auth,admin,wrap(async(req,res)=>{
 const email=String(req.body?.email||'').trim().toLowerCase(),employeeCode=req.body?.employeeCode
 if(!validEmail(email)||typeof employeeCode!=='string'||!/^[-_a-zA-Z0-9]{2,40}$/.test(employeeCode))return fail(res,400,'Email hoặc mã nhân viên không hợp lệ')
 const c=await pool.getConnection()
 try{await c.beginTransaction()
  const [[u]]=await c.execute('SELECT id,role FROM users WHERE email=? FOR UPDATE',[email])
  if(!u||u.role!=='customer'){await c.rollback();return fail(res,409,'Cần tài khoản khách hàng đang tồn tại')}
  await c.execute(`UPDATE users SET role='staff' WHERE id=?`,[u.id])
  await c.execute('DELETE FROM user_roles WHERE user_id=?',[u.id])
  await c.execute(`INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='staff'`,[u.id])
  await c.execute('INSERT INTO staff_profiles(user_id,employee_code,hired_at) VALUES(?,?,CURDATE())',[u.id,employeeCode])
  await c.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[req.user.id,'staff.promoted','users',u.id])
  await c.commit();res.json({ok:true})
 }catch(e){await c.rollback();if(e.code==='ER_DUP_ENTRY')return fail(res,409,'Mã nhân viên đã được sử dụng');throw e}finally{c.release()}
}))
app.use((err,req,res,next)=>{console.error(err);if(res.headersSent)return next(err);fail(res,err.status||500,err.status?err.message:'Lỗi máy chủ; kiểm tra Terminal backend')})
// Chuyển danh mục cũ (Áo, Quần, Giày...) sang 2 danh mục mới; sản phẩm cũ mặc định vào "Thời trang nam", admin có thể sửa lại.
pool.query("UPDATE products SET category='Thời trang nam' WHERE category NOT IN ('Thời trang nam','Thời trang nữ')").catch(e=>console.error('Không chuyển được danh mục cũ:',e.message))
const port=Number(process.env.PORT||3001)
app.listen(port,()=>console.log(`Backend đang chạy tại http://localhost:${port}/api/health`))
