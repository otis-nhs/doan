import { reactive, watch } from 'vue'
export const store = reactive({products:[],users:[],orders:[],reviews:[],cart:[],user:null})
// Chỉ giỏ hàng lưu tạm cục bộ; tài khoản/sản phẩm/đơn hàng do MySQL quản lý.
try{store.cart=JSON.parse(localStorage.getItem('doan4_cart_v2')||'[]')}catch{}
watch(()=>store.cart,cart=>localStorage.setItem('doan4_cart_v2',JSON.stringify(cart)),{deep:true})
export const currency=v=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(Number(v)||0)
export function notify(text){window.dispatchEvent(new CustomEvent('moda-toast',{detail:text}))}
export function addCart(id,size='M',quantity=1){let p=store.products.find(x=>x.id===id);if(!p||p.stock<1)return notify('Sản phẩm đã hết hàng');let item=store.cart.find(x=>x.id===id&&x.size===size);let current=item?.qty||0;if(current+quantity>p.stock)return notify('Số lượng vượt tồn kho');if(item)item.qty+=quantity;else store.cart.push({id,size,qty:quantity});notify('Đã thêm vào giỏ hàng')}
export function total(){return store.cart.reduce((sum,c)=>sum+c.qty*(store.products.find(p=>p.id===c.id)?.price||0),0)}
