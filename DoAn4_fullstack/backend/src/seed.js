import 'dotenv/config'
import bcrypt from 'bcryptjs'
import {pool} from './db.js'
if(!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD||process.env.ADMIN_PASSWORD==='CHOOSE_A_STRONG_PASSWORD_HERE'||process.env.ADMIN_PASSWORD.length<10){console.error('Hãy đặt ADMIN_EMAIL và ADMIN_PASSWORD dài >=10 ký tự trong backend/.env');process.exit(1)}
const products=[
 ['Áo sơ mi Oxford Premium','Thời trang nam',429000,550000,35,'Bán chạy','https://images.unsplash.com/photo-1598032895397-b9472444bf93?w=800&auto=format&fit=crop&q=85','Phom dáng hiện đại, chất vải cotton thoáng mát.',4.9],
 ['Áo thun Essential Cotton','Thời trang nam',249000,320000,65,'Mới','https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=85','Áo thun tối giản, chất liệu mềm mại.',4.8],
 ['Áo khoác Denim Classic','Thời trang nam',799000,990000,19,'Hot','https://images.unsplash.com/photo-1544923246-77307dd654cb?w=800&auto=format&fit=crop&q=85','Denim bền bỉ, đường may chỉn chu.',4.9],
 ['Quần jeans Straight Fit','Thời trang nam',599000,750000,28,'Bán chạy','https://images.unsplash.com/photo-1542272604-787c3835535d?w=800&auto=format&fit=crop&q=85','Jeans ống đứng thoải mái.',4.7],
 ['Áo blazer Modern Form','Thời trang nữ',1190000,1490000,12,'Premium','https://images.unsplash.com/photo-1591047139829-d91aecb6caea?w=800&auto=format&fit=crop&q=85','Blazer thanh lịch hiện đại.',4.8],
 ['Quần tây Relaxed','Thời trang nữ',549000,690000,42,'Mới','https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?w=800&auto=format&fit=crop&q=85','Quần tây tối giản, dễ mặc.',4.6],
 ['Túi đeo chéo Everyday','Thời trang nữ',329000,420000,24,'Hot','https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=800&auto=format&fit=crop&q=85','Thiết kế gọn gàng, nhiều ngăn.',4.7],
 ['Sneaker Urban White','Thời trang nam',899000,1090000,20,'Mới','https://images.unsplash.com/photo-1549298916-b41d501d3772?w=800&auto=format&fit=crop&q=85','Sneaker trắng phong cách thường ngày.',4.9]
]
try{
 const [existing]=await pool.query('SELECT COUNT(*) AS count FROM products')
 if(existing[0].count===0){for(const p of products)await pool.execute('INSERT INTO products(name,category,price,old_price,stock,tag,image,description,rating) VALUES(?,?,?,?,?,?,?,?,?)',p);console.log('Đã thêm 8 sản phẩm demo')}
 const email=process.env.ADMIN_EMAIL.toLowerCase().trim(),hash=await bcrypt.hash(process.env.ADMIN_PASSWORD,12)
 const [[u]]=await pool.execute('SELECT id FROM users WHERE email=?',[email])
 if(!u){await pool.execute('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',['Quản trị viên',email,hash,'admin']);console.log('Đã tạo tài khoản admin')}
 else console.log('Admin đã tồn tại; không ghi đè mật khẩu')
 const [[adminUser]]=await pool.execute('SELECT id FROM users WHERE email=?',[email])
 if(adminUser)await pool.execute("INSERT IGNORE INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='admin'",[adminUser.id])
}finally{await pool.end()}
