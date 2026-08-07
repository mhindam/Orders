import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ref, onValue, set } from 'firebase/database';
import { db } from './firebase';

function OrderTimer({ orderId, orderTime, status }: { orderId: string, orderTime: number, status: string }) {
  const [elapsed, setElapsed] = useState(0);
  const isDone = status === 'DELIVERED' || status === 'COMPLETED';

  useEffect(() => {
    // Check if we have a saved stop time
    const stopTimeKey = `smile_order_stop_${orderId}`;
    let stopTime = localStorage.getItem(stopTimeKey);
    
    if (isDone && !stopTime) {
      stopTime = Date.now().toString();
      localStorage.setItem(stopTimeKey, stopTime);
    }

    if (stopTime) {
      setElapsed(Math.floor((parseInt(stopTime) - orderTime) / 1000));
      return;
    }

    const tick = () => {
      setElapsed(Math.floor((Date.now() - orderTime) / 1000));
    };
    tick();
    const int = setInterval(tick, 1000);
    return () => clearInterval(int);
  }, [orderId, orderTime, isDone]);
  
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  return <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--primary)', direction: 'ltr' }}>{mins}:{secs.toString().padStart(2, '0')}</div>;
}

export default function App() {
  const [storeId, setStoreId] = useState('store_1');
  const [storeTitle, setStoreTitle] = useState('باب رزق');
  const [storeMsg, setStoreMsg] = useState('اطلب الآن ويصلك حتي مكانك');
  const [isDelivery, setIsDelivery] = useState(false);

  const [categories, setCategories] = useState([{ id: 'all', name: 'الكل' }]);
  const [products, setProducts] = useState<any[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<any>({});
  
  const [activeCategory, setActiveCategory] = useState('all');
  const [cart, setCart] = useState<Record<string, number>>({});
  
  const [customer, setCustomer] = useState({ name: '', phone: '', address: '' });
  
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState('PAY_ON_DELIVERY');
  const [receiptData, setReceiptData] = useState<string | null>(null);
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [successOrderId, setSuccessOrderId] = useState<string | null>(null);
  
  const [isTrackOpen, setIsTrackOpen] = useState(false);
  const [myOrdersData, setMyOrdersData] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);

  // Initialize from URL and LocalStorage
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const sid = urlParams.get('storeId') || 'store_1';
    const title = urlParams.get('title') || 'باب رزق';
    const msg = urlParams.get('msg') || 'اطلب الآن ويصلك حتي مكانك';
    
    setStoreId(sid);
    setStoreTitle(title);
    setStoreMsg(msg);

    if (title.includes("دليفري") || title.includes("خارجي") || title.includes("توصيل")) {
      setIsDelivery(true);
    }

    try {
      const rawCart = localStorage.getItem('smile_cart_v1_' + sid);
      if (rawCart) {
        const parsed = JSON.parse(rawCart);
        if (parsed.cart) setCart(parsed.cart);
      }
    } catch (e) {
      console.warn('LocalStorage error', e);
    }
  }, []);

  // Save Cart to LocalStorage
  useEffect(() => {
    if (!storeId) return;
    try {
      localStorage.setItem('smile_cart_v1_' + storeId, JSON.stringify({ cart }));
    } catch (e) {
      console.warn(e);
    }
  }, [cart, storeId]);

  // Firebase Subscriptions
  useEffect(() => {
    if (!storeId) return;

    const menuRef = ref(db, storeId + '/menu');
    const unsubMenu = onValue(menuRef, (snap) => {
      try {
        const data = snap.val() || {};
        let cats = data.categories || [];
        if (typeof cats === 'object' && !Array.isArray(cats)) cats = Object.values(cats);
        cats = cats.filter((c: any) => c && c.name);
        
        setCategories([{ id: 'all', name: 'الكل' }, ...cats.map((c: any) => ({ id: c.name, name: c.name }))]);
        
        let prods = data.products || [];
        if (typeof prods === 'object' && !Array.isArray(prods)) prods = Object.values(prods);
        prods = prods.filter((p: any) => p && p.name && p.price != null);
        
        setProducts(prods.map((p: any) => ({
          id: p.id,
          cat: p.category || 'all',
          name: p.name,
          price: parseFloat(p.price) || 0,
          img: p.imageUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(p.name)}&background=random`
        })));
        setLoading(false);
      } catch (err) {
        console.error('Error parsing menu data:', err);
        setLoading(false);
      }
    });

    const paymentRef = ref(db, storeId + '/settings/payment');
    const unsubPayment = onValue(paymentRef, (snap) => {
      setPaymentSettings(snap.val() || {});
    });

    return () => {
      unsubMenu();
      unsubPayment();
    };
  }, [storeId]);

  // Cart Functions
  const addToCart = (productId: string) => {
    setCart(prev => ({ ...prev, [productId]: (prev[productId] || 0) + 1 }));
  };

  const updateQty = (productId: string, delta: number) => {
    setCart(prev => {
      const current = prev[productId] || 0;
      const next = Math.max(0, current + delta);
      const newCart = { ...prev };
      if (next === 0) {
        delete newCart[productId];
      } else {
        newCart[productId] = next;
      }
      return newCart;
    });
  };

  const cartEntries = Object.entries(cart).filter(([_, qty]) => qty > 0);
  const cartCount = cartEntries.reduce((sum, [_, qty]) => sum + qty, 0);
  const cartTotal = cartEntries.reduce((sum, [id, qty]) => {
    const prod = products.find(p => p.id == id);
    return sum + ((prod?.price || 0) * qty);
  }, 0);

  const money = (val: number) => (val % 1 === 0 ? val : val.toFixed(2)) + ' ج.م';

  // Checkout Handlers
  const handleCheckoutNext = () => {
    if (cartCount === 0) return alert("السلة فارغة!");
    if (!customer.name.trim()) return alert("الرجاء إدخال الاسم الكريم");
    if (!customer.phone.trim()) return alert("الرجاء إدخال رقم الهاتف للتواصل");
    if (isDelivery && !customer.address.trim()) return alert("الرجاء إدخال العنوان لتوصيل الطلب");
    setCheckoutStep(2);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptData(reader.result as string);
      setReceiptName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const submitOrder = async () => {
    if ((paymentMethod === 'INSTAPAY' || paymentMethod === 'WALLET') && !receiptData) {
      return alert('الرجاء إرفاق صورة تحويل الدفع لتأكيد الطلب!');
    }

    const items = cartEntries.map(([id, qty]) => {
      const prod = products.find(p => p.id == id);
      if (!prod) return null;
      return { productId: prod.id.toString(), name: prod.name, price: prod.price, quantity: qty };
    }).filter(Boolean);

    const orderId = Math.floor(10000 + Math.random() * 90000).toString();
    const payload = {
      id: orderId,
      storeId,
      orgId: storeId,
      title: storeTitle,
      explanatoryMessage: storeMsg,
      totalAmount: cartTotal,
      customerName: customer.name.trim(),
      customerPhone: customer.phone.trim(),
      customerAddress: customer.address.trim(),
      paymentMethod,
      paymentProofImage: receiptData || "",
      isPaid: false,
      status: 'PENDING',
      orderTime: Date.now(),
      items
    };

    setIsSubmitting(true);
    try {
      const orderRef = ref(db, `${storeId}/orders/${orderId}`);
      await set(orderRef, payload);
      
      // Save order to local list for tracking
      try {
        const rawOrders = localStorage.getItem('smile_my_orders_v1_' + storeId);
        const orderList = rawOrders ? JSON.parse(rawOrders) : [];
        orderList.unshift(orderId);
        localStorage.setItem('smile_my_orders_v1_' + storeId, JSON.stringify(orderList));
      } catch (e) {}

      // Clear customer details
      setCustomer({ name: '', phone: '', address: '' });
      try {
        localStorage.removeItem('smile_customer_v1_' + storeId);
      } catch (e) {}
      
      setSuccessOrderId(orderId);
      setCart({});
      setPaymentMethod('PAY_ON_DELIVERY');
      setReceiptData(null);
      setReceiptName(null);
      setIsCheckoutOpen(false);
      setCheckoutStep(1);
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء إرسال الطلب. الرجاء المحاولة لاحقاً.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Tracking Handlers
  useEffect(() => {
    if (!isTrackOpen) return;
    
    let unsubscribes: (() => void)[] = [];
    
    try {
      const raw = localStorage.getItem('smile_my_orders_v1_' + storeId);
      const list = raw ? JSON.parse(raw) : [];
      
      setMyOrdersData([]); // reset
      
      list.forEach((id: string) => {
        const orderRef = ref(db, `${storeId}/orders/${id}`);
        const unsub = onValue(orderRef, (snap) => {
          const data = snap.val();
          if (data) {
            if (data.status === 'DELIVERED' || data.status === 'COMPLETED' || data.status === 'CANCELLED') {
              try {
                const currentRaw = localStorage.getItem('smile_my_orders_v1_' + storeId);
                let currentList = currentRaw ? JSON.parse(currentRaw) : [];
                currentList = currentList.filter((savedId: string) => savedId !== data.id);
                localStorage.setItem('smile_my_orders_v1_' + storeId, JSON.stringify(currentList));
              } catch (e) {}
              
              setMyOrdersData(prev => prev.filter(o => o.id !== data.id));
            } else {
              setMyOrdersData(prev => {
                const exists = prev.find(o => o.id === data.id);
                if (exists) {
                  return prev.map(o => o.id === data.id ? data : o);
                }
                return [...prev, data].sort((a,b) => b.orderTime - a.orderTime);
              });
            }
          }
        });
        unsubscribes.push(unsub);
      });
    } catch(e) {}
    
    return () => {
      unsubscribes.forEach(u => u());
    };
  }, [isTrackOpen, storeId]);

  // Views
  if (successOrderId) {
    return (
      <div className="success-view show">
        <div className="success-card">
          <div className="checkmark">
            <svg viewBox="0 0 52 52">
              <path d="M14 27l7 7 17-17" strokeDasharray="50" strokeDashoffset="50" style={{ animation: 'dash .6s .2s forwards linear' }}></path>
            </svg>
          </div>
          <div className="success-title">تم استلام طلبك بنجاح!</div>
          <div className="muted">يمكنك أخذ لقطة شاشة لرقم الطلب التالي لتتبعه</div>
          <div className="order-id" dir="ltr">#{successOrderId}</div>
          <button className="confirm-btn" onClick={() => setSuccessOrderId(null)} style={{ marginTop: 10 }}>طلب جديد</button>
        </div>
        <style dangerouslySetInnerHTML={{__html: '@keyframes dash{to{stroke-dashoffset:0}}'}} />
      </div>
    );
  }

  return (
    <div className="app">
      <header className="top-header">
        <div className="store-info">
          <h1 className="store-name">{storeTitle}</h1>
          <p className="tagline">{storeMsg}</p>
        </div>
        <button className="track-order-btn" onClick={() => setIsTrackOpen(true)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
          تتبع الطلبات
        </button>
      </header>

      <nav className="categories" aria-label="أقسام القائمة">
        {categories.map(cat => (
          <div 
            key={cat.id} 
            className={`cat ${activeCategory === cat.id ? 'active' : ''}`}
            onClick={() => setActiveCategory(cat.id)}
          >
            {cat.name}
          </div>
        ))}
      </nav>

      <main className="grid" aria-live="polite">
        {loading && <div className="loading">جاري تحميل القائمة...</div>}
        {!loading && products.length === 0 && <div className="loading">لا يوجد منتجات متاحة الآن</div>}
        
        {products.filter(p => activeCategory === 'all' || p.cat === activeCategory).map(p => (
          <article key={p.id} className="product-card" onClick={() => addToCart(p.id)}>
            <div className="img-wrapper">
              <img className="card-img" loading="lazy" alt={p.name} src={p.img} />
            </div>
            <div className="card-content">
              <div className="card-info">
                <div className="title">{p.name}</div>
                <div className="price">{money(p.price)}</div>
              </div>
              <button className="add-btn" onClick={(e) => { e.stopPropagation(); addToCart(p.id); }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              </button>
            </div>
          </article>
        ))}
      </main>

      <div className={`cart-bar ${cartCount > 0 ? 'visible' : ''}`} aria-hidden={cartCount === 0}>
        <div className="cart-summary">
          <div style={{ textAlign: 'right' }}>
            <div className="cart-total">{money(cartTotal)}</div>
            <div className="muted">{cartCount} عنصر</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button className="checkout-btn" onClick={() => setIsCheckoutOpen(true)}>إتمام الطلب</button>
        </div>
      </div>

      {/* Checkout Modal */}
      {isCheckoutOpen && (
        <div className="overlay open" onClick={(e) => { if(e.target === e.currentTarget) setIsCheckoutOpen(false); }}>
          <div className="modal">
            {checkoutStep === 1 && (
              <>
                <div className="content">
                  <h3>مراجعة السلة</h3>
                  <div className="items-list">
                    {cartEntries.length === 0 ? <div className="muted">السلة فارغة</div> : cartEntries.map(([id, qty]) => {
                      const prod = products.find(p => p.id == id);
                      if (!prod) return null;
                      return (
                        <div key={id} className="cart-item">
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontWeight: 800 }}>{prod.name}</div>
                            <div className="muted">{money(prod.price)} لكل وحدة</div>
                          </div>
                          <div className="qty-controls">
                            <button className="qty-btn" onClick={() => updateQty(id, -1)}>-</button>
                            <div style={{ minWidth: 34, textAlign: 'center' }}>{qty}</div>
                            <button className="qty-btn" onClick={() => updateQty(id, 1)}>+</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <h3>تفاصيل العميل</h3>
                  <div className="form-row">
                    <input type="text" placeholder="الاسم" required value={customer.name} onChange={e => setCustomer({...customer, name: e.target.value})} />
                    <input type="tel" placeholder="رقم الهاتف" required value={customer.phone} onChange={e => setCustomer({...customer, phone: e.target.value})} />
                    {isDelivery && (
                      <textarea rows={2} placeholder="العنوان / ملاحظات" required value={customer.address} onChange={e => setCustomer({...customer, address: e.target.value})} />
                    )}
                  </div>
                </div>
                <div className="modal-footer">
                  <div className="muted">الإجمالي: <strong>{money(cartTotal)}</strong></div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="confirm-btn" onClick={handleCheckoutNext}>متابعة الدفع</button>
                    <button className="qty-btn" onClick={() => setIsCheckoutOpen(false)}>إلغاء</button>
                  </div>
                </div>
              </>
            )}

            {checkoutStep === 2 && (
              <>
                <div className="content">
                  <h3>طريقة الدفع</h3>
                  <div className="payment-methods">
                    <div className={`payment-option ${paymentMethod === 'PAY_ON_DELIVERY' ? 'active' : ''}`} onClick={() => setPaymentMethod('PAY_ON_DELIVERY')}>
                      <input type="radio" checked={paymentMethod === 'PAY_ON_DELIVERY'} readOnly />
                      <label style={{ flex: 1, cursor: 'pointer', fontWeight: 600 }}>الدفع عند الاستلام</label>
                    </div>
                    
                    <div className={`payment-option ${paymentMethod === 'INSTAPAY' ? 'active' : ''}`} onClick={() => setPaymentMethod('INSTAPAY')}>
                      <input type="radio" checked={paymentMethod === 'INSTAPAY'} readOnly />
                      <label style={{ flex: 1, cursor: 'pointer', fontWeight: 600 }}>انستا باي (InstaPay)</label>
                    </div>
                    
                    <div className={`payment-option ${paymentMethod === 'WALLET' ? 'active' : ''}`} onClick={() => setPaymentMethod('WALLET')}>
                      <input type="radio" checked={paymentMethod === 'WALLET'} readOnly />
                      <label style={{ flex: 1, cursor: 'pointer', fontWeight: 600 }}>محفظة إلكترونية</label>
                    </div>
                  </div>

                  {paymentMethod === 'INSTAPAY' && (
                    <div className="payment-details">
                      <div style={{ fontWeight: 700, color: '#1e40af', marginBottom: '0.5rem' }}>حساب / رقم انستا باي:</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1d4ed8' }} dir="ltr">{paymentSettings.instaPayAddress || 'غير محدد'}</div>
                      <div className="file-input" style={{ marginTop: '1rem' }}>
                        <label className="file-label" htmlFor="instapayReceiptInput">إرفاق صورة التحويل *</label>
                        <input type="file" id="instapayReceiptInput" accept="image/*" onChange={handleFileUpload} />
                        <span className="muted">{receiptName}</span>
                      </div>
                    </div>
                  )}

                  {paymentMethod === 'WALLET' && (
                    <div className="payment-details">
                      <div style={{ fontWeight: 700, color: '#5b21b6', marginBottom: '0.5rem' }}>رقم المحفظة:</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#6d28d9' }} dir="ltr">{paymentSettings.walletPhoneNumber || 'غير محدد'}</div>
                      <div className="file-input" style={{ marginTop: '1rem' }}>
                        <label className="file-label" htmlFor="walletReceiptInput">إرفاق صورة التحويل *</label>
                        <input type="file" id="walletReceiptInput" accept="image/*" onChange={handleFileUpload} />
                        <span className="muted">{receiptName}</span>
                      </div>
                    </div>
                  )}
                </div>
                <div className="modal-footer">
                  <div style={{ display: 'flex', gap: 8, width: '100%', justifyContent: 'space-between' }}>
                    <button className="qty-btn" onClick={() => setCheckoutStep(1)}>رجوع</button>
                    <button className="confirm-btn" onClick={submitOrder} disabled={isSubmitting}>{isSubmitting ? 'جارٍ الإرسال...' : 'تأكيد الطلب'}</button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Track Modal */}
      {isTrackOpen && (
        <div className="track-view-page" style={{ position: 'fixed', inset: 0, background: '#f5f7f9', zIndex: 100, overflowY: 'auto', padding: '24px 16px', direction: 'rtl' }}>
          <div style={{ maxWidth: 800, margin: '0 auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, background: 'white', padding: '16px 20px', borderRadius: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
              <h2 style={{ margin: 0, fontWeight: 800, color: '#111827' }}>تتبع طلباتي</h2>
              <button className="qty-btn" onClick={() => setIsTrackOpen(false)}>رجوع</button>
            </div>
            
            {myOrdersData.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--muted)', background: 'white', borderRadius: 16, border: '1px dashed #cbd5e1' }}>
                لا توجد طلبات سابقة
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {myOrdersData.map(order => {
                  let statusAr = order.status;
                  if (statusAr === 'PENDING') statusAr = 'قيد المراجعة';
                  if (statusAr === 'PREPARING') statusAr = 'جاري التحضير';
                  if (statusAr === 'ON_THE_WAY') statusAr = 'في الطريق';
                  if (statusAr === 'DELIVERED') statusAr = 'تم التسليم';
                  if (statusAr === 'COMPLETED') statusAr = 'مكتمل';
                  if (statusAr === 'CANCELLED') statusAr = 'ملغي';
                  
                  return (
                    <div key={order.id} style={{ background: 'white', padding: 20, borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.05)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: '1px solid #f1f5f9' }}>
                      <div>
                        <div style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: 4, color: '#111827' }}>طلب #{order.id}</div>
                        <div style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: 8 }}>{new Date(order.orderTime).toLocaleString('ar-EG')}</div>
                        <div style={{ fontWeight: 700, color: (order.status === 'DELIVERED' || order.status === 'COMPLETED') ? '#10b981' : 'var(--accent)' }}>{statusAr}</div>
                      </div>
                      <div style={{ textAlign: 'center', background: '#f8fafc', padding: '10px 16px', borderRadius: 12, border: '1px solid #e5e7eb' }}>
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: 4, fontWeight: 700 }}>الوقت المستغرق</div>
                        <OrderTimer orderId={order.id} orderTime={order.orderTime} status={order.status} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
