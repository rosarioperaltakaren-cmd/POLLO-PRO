
import { useEffect, useMemo, useState } from "react";
import {
  collection, deleteDoc, doc, getDoc, getDocs, runTransaction,
  setDoc, updateDoc,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  inMemoryPersistence
} from "firebase/auth";
import { auth, db } from "./firebase/config";
import "./App.css";

const initialProducts = [
  { id: 1, name: "Pollo entero", category: "Pollos", price: 65, stock: 25, minStock: 5 },
  { id: 2, name: "Medio pollo", category: "Pollos", price: 35, stock: 30, minStock: 5 },
  { id: 3, name: "Cuarto de pollo", category: "Pollos", price: 20, stock: 40, minStock: 8 },
  { id: 4, name: "Octavo de pollo", category: "Pollos", price: 12, stock: 40, minStock: 8 },
  { id: 5, name: "Porción de papas", category: "Complementos", price: 8, stock: 50, minStock: 10 },
  { id: 6, name: "Ensalada", category: "Complementos", price: 6, stock: 35, minStock: 8 },
  { id: 7, name: "Inca Kola  personal", category: "Bebidas", price: 4, stock: 40, minStock: 10 },
  { id: 8, name: "Gaseosa 1 litro", category: "Bebidas", price: 9, stock: 25, minStock: 5 },
  { id: 9, name: "Gaseosa 1.5 litros", category: "Bebidas", price: 12, stock: 20, minStock: 5 },
];

const initialSales = [];
const money = (value) => `S/ ${Number(value || 0).toFixed(2)}`;

function loadStorage(key, fallback) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function PolleriaApp({ user, onLogout }) {
  const [page, setPage] = useState("dashboard");

  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [cloudError, setCloudError] = useState("");

  const [cart, setCart] = useState([]);
  const [service, setService] = useState("Mesa");
  const [payment, setPayment] = useState("Efectivo");
  const [customer, setCustomer] = useState("");
  const [table, setTable] = useState("");
  const [address, setAddress] = useState("");
  const [notice, setNotice] = useState("");

  const [editingId, setEditingId] = useState(null);
  const [productForm, setProductForm] = useState({
    name: "",
    category: "Pollos",
    price: "",
    stock: "",
    minStock: "5",
  });

  useEffect(() => {
    let active = true;

    async function loadCloudData() {
      setCloudLoaded(false);
      setCloudError("");
      try {
        const userRoot = `users/${user.uid}`;
        const productsRef = collection(db, userRoot, "products");
        const salesRef = collection(db, userRoot, "sales");
        const migrationRef = doc(db, userRoot, "settings", "migration");
        const migrationSnap = await getDoc(migrationRef);

        if (!migrationSnap.exists()) {
          const [cloudProducts, cloudSales] = await Promise.all([
            getDocs(productsRef), getDocs(salesRef),
          ]);
          const localProducts = loadStorage("pollopro_products", initialProducts);
          const localSales = loadStorage("pollopro_sales", initialSales);

          if (cloudProducts.empty) {
            for (const product of localProducts) {
              await setDoc(doc(productsRef, String(product.id)), product);
            }
          }
          if (cloudSales.empty) {
            for (const sale of localSales) {
              await setDoc(doc(salesRef, String(sale.id)), sale);
            }
          }
          await setDoc(migrationRef, { completedAt: new Date().toISOString() });
        }

        const [productsSnapshot, salesSnapshot] = await Promise.all([
          getDocs(productsRef), getDocs(salesRef),
        ]);
        const cloudProducts = productsSnapshot.docs.map((item) => item.data());
        const cloudSales = salesSnapshot.docs.map((item) => item.data())
          .sort((a, b) => new Date(b.date) - new Date(a.date));

        // Si una cuenta nueva no tenía productos locales, cargar el menú inicial una sola vez.
        if (cloudProducts.length === 0) {
          for (const product of initialProducts) {
            await setDoc(doc(productsRef, String(product.id)), product);
          }
          if (active) setProducts(initialProducts);
        } else if (active) {
          setProducts(cloudProducts);
        }
        if (active) setSales(cloudSales);
        if (active) setCloudLoaded(true);
      } catch (error) {
        console.error("Error cargando datos de Firebase:", error);
        if (active) setCloudError("No se pudieron cargar los datos de Firebase. Revisa la conexión, las variables .env.local y las reglas de Firestore. Después, vuelve a cargar la página.");
      }
    }

    loadCloudData();
    return () => { active = false; };
  }, [user.uid]);

  useEffect(() => {
    if (cloudLoaded) localStorage.setItem("pollopro_products", JSON.stringify(products));
  }, [products, cloudLoaded]);

  useEffect(() => {
    if (cloudLoaded) localStorage.setItem("pollopro_sales", JSON.stringify(sales));
  }, [sales, cloudLoaded]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );

  const today = new Date().toLocaleDateString("es-PE");

  const todaySales = sales.filter(
    (sale) => new Date(sale.date).toLocaleDateString("es-PE") === today
  );

  const todayTotal = todaySales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const ordersTotal = sales.filter((sale) => sale.status !== "Cancelado").reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const pendingOrders = sales.filter((sale) => ["Pendiente", "En preparación"].includes(sale.status));

  const lowStock = products.filter((product) => product.stock <= product.minStock);

  const totalUnits = products.reduce((sum, product) => sum + product.stock, 0);

  const bestSelling = useMemo(() => {
    const quantities = {};
    sales.forEach((sale) => {
      sale.items.forEach((item) => {
        quantities[item.name] = (quantities[item.name] || 0) + item.quantity;
      });
    });

    return Object.entries(quantities).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [sales]);

  function showNotice(message) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3000);
  }

  function addToCart(product) {
    if (product.stock <= 0) {
      showNotice("Este producto no tiene stock disponible.");
      return;
    }

    const existing = cart.find((item) => item.id === product.id);
    const quantityInCart = existing ? existing.quantity : 0;

    if (quantityInCart >= product.stock) {
      showNotice("No hay suficiente stock disponible.");
      return;
    }

    if (existing) {
      setCart(cart.map((item) =>
        item.id === product.id
          ? { ...item, quantity: item.quantity + 1 }
          : item
      ));
    } else {
      setCart([...cart, {
        id: product.id,
        name: product.name,
        price: Number(product.price),
        quantity: 1,
      }]);
    }
  }

  function changeQuantity(id, value) {
    const quantity = Math.max(1, Number(value) || 1);
    const product = products.find((item) => item.id === id);

    if (!product) return;

    const otherQuantity = cart
      .filter((item) => item.id !== id)
      .reduce((sum, item) => sum + item.quantity, 0);

    if (quantity > product.stock) {
      showNotice("La cantidad supera el stock disponible.");
      return;
    }

    setCart(cart.map((item) =>
      item.id === id ? { ...item, quantity } : item
    ));
  }

  function removeFromCart(id) {
    setCart(cart.filter((item) => item.id !== id));
  }

  async function finishSale() {
    if (!cloudLoaded) {
      showNotice("Espera a que termine de cargar la información.");
      return;
    }
    if (cart.length === 0) {
      showNotice("Agrega productos antes de registrar la venta.");
      return;
    }
    if (service === "Mesa" && !table.trim()) {
      showNotice("Ingresa el número de mesa.");
      return;
    }
    if (service === "Delivery" && !address.trim()) {
      showNotice("Ingresa la dirección de entrega.");
      return;
    }

    const saleId = Date.now();
    const newSale = {
      id: saleId,
      number: sales.length + 1,
      date: new Date().toISOString(),
      customer: customer.trim() || "Cliente general",
      service,
      table: service === "Mesa" ? table : "",
      address: service === "Delivery" ? address : "",
      payment,
      items: cart,
      total: cartTotal,
      status: "Pendiente",
    };

    try {
      await runTransaction(db, async (transaction) => {
        const productRefs = cart.map((item) => doc(db, `users/${user.uid}/products/${item.id}`));
        const productSnapshots = [];
        for (const productRef of productRefs) {
          productSnapshots.push(await transaction.get(productRef));
        }
        productSnapshots.forEach((snapshot, index) => {
          const item = cart[index];
          if (!snapshot.exists() || Number(snapshot.data().stock) < item.quantity) {
            throw new Error(`Stock insuficiente para ${item.name}.`);
          }
        });
        productSnapshots.forEach((snapshot, index) => {
          const item = cart[index];
          transaction.update(productRefs[index], { stock: Number(snapshot.data().stock) - item.quantity });
        });
        transaction.set(doc(db, `users/${user.uid}/sales/${saleId}`), newSale);
      });

      setProducts((current) => current.map((product) => {
        const soldItem = cart.find((item) => item.id === product.id);
        return soldItem ? { ...product, stock: product.stock - soldItem.quantity } : product;
      }));
      setSales((current) => [newSale, ...current]);
      setCart([]);
      setCustomer("");
      setTable("");
      setAddress("");
      setService("Mesa");
      setPayment("Efectivo");
      showNotice("¡Venta registrada correctamente en Firebase!");
      setPage("kitchen");
    } catch (error) {
      console.error(error);
      showNotice(error.message || "No se pudo registrar la venta.");
    }
  }

  async function updateSaleStatus(id, status) {
    try {
      await updateDoc(doc(db, `users/${user.uid}/sales/${id}`), { status });
      setSales((current) => current.map((sale) => sale.id === id ? { ...sale, status } : sale));
      showNotice("Estado del pedido actualizado.");
    } catch (error) {
      console.error(error);
      showNotice("No se pudo actualizar el estado del pedido.");
    }
  }

  function resetProductForm() {
    setEditingId(null);
    setProductForm({
      name: "",
      category: "Pollos",
      price: "",
      stock: "",
      minStock: "5",
    });
  }

  async function saveProduct(event) {
    event.preventDefault();
    const name = productForm.name.trim();
    const price = Number(productForm.price);
    const stock = Number(productForm.stock);
    const minStock = Number(productForm.minStock);
    if (!name || price <= 0 || stock < 0 || minStock < 0) {
      showNotice("Completa los datos del producto correctamente.");
      return;
    }

    const product = editingId !== null
      ? { ...products.find((item) => item.id === editingId), ...productForm, name, price, stock, minStock }
      : { id: Date.now(), ...productForm, name, price, stock, minStock };

    try {
      await setDoc(doc(db, `users/${user.uid}/products/${product.id}`), product);
      if (editingId !== null) {
        setProducts((current) => current.map((item) => item.id === editingId ? product : item));
        showNotice("Producto actualizado en Firebase.");
      } else {
        setProducts((current) => [...current, product]);
        showNotice("Producto agregado a Firebase.");
      }
      resetProductForm();
    } catch (error) {
      console.error(error);
      showNotice("No se pudo guardar el producto.");
    }
  }

  function editProduct(product) {
    setEditingId(product.id);
    setProductForm({
      name: product.name,
      category: product.category,
      price: String(product.price),
      stock: String(product.stock),
      minStock: String(product.minStock),
    });
    setPage("products");
  }

  async function deleteProduct(id) {
    const usedInCart = cart.some((item) => item.id === id);
    if (usedInCart) {
      showNotice("Retira el producto del carrito antes de eliminarlo.");
      return;
    }
    if (!window.confirm("¿Deseas eliminar este producto?")) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/products/${id}`));
      setProducts((current) => current.filter((product) => product.id !== id));
      showNotice("Producto eliminado de Firebase.");
    } catch (error) {
      console.error(error);
      showNotice("No se pudo eliminar el producto.");
    }
  }

  function exportSales() {
    if (sales.length === 0) {
      showNotice("Todavía no hay ventas para exportar.");
      return;
    }

    const rows = [
      ["N°", "Fecha", "Cliente", "Atención", "Pago", "Productos", "Total", "Estado"],
      ...sales.map((sale) => [
        sale.number,
        new Date(sale.date).toLocaleString("es-PE"),
        sale.customer,
        sale.service,
        sale.payment,
        sale.items.map((item) => `${item.name} x${item.quantity}`).join(" | "),
        sale.total.toFixed(2),
        sale.status,
      ]),
    ];

    const csv = "\uFEFF" + rows.map((row) =>
      row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")
    ).join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "ventas-pollo-pro.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!cloudLoaded) {
    return <div className="auth-screen"><div className="auth-card"><div className="auth-logo">🍗</div><h1>POLLO PRO</h1><p>{cloudError || "Conectando con Firebase y cargando tus datos..."}</p>{cloudError ? <button className="primary-button full-button" onClick={() => window.location.reload()}>Volver a intentar</button> : <div className="loading-spinner" />}</div></div>;
  }

  const navItems = [
    { id: "dashboard", icon: "▦", label: "Inicio" },
    { id: "pos", icon: "＋", label: "Cajero" },
    { id: "kitchen", icon: "♨", label: "Cocina" },
    { id: "sales", icon: "▤", label: "Ventas y pedidos" },
    { id: "products", icon: "🍗", label: "Productos" },
    { id: "reports", icon: "▥", label: "Reportes" },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">🍗</div>
          <div>
            <h2>POLLO PRO</h2>
            <span>Sistema de gestión</span>
          </div>
        </div>

        <div className="menu-label">MENÚ PRINCIPAL</div>
        <nav>
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-link ${page === item.id ? "active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-status">
            <span className="status-dot"></span>
            Sistema operativo
          </div>
          <small>POLLO PRO · Versión 1.0</small>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <p className="eyebrow">GESTIÓN DE POLLERÍA</p>
            <h1>
              {navItems.find((item) => item.id === page)?.label || "Inicio"}
            </h1>
          </div>
          <div className="topbar-right">
            <span className="date-label">{new Date().toLocaleDateString("es-PE", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}</span>
            <div className="user-avatar">PP</div><button className="logout-button" onClick={onLogout}>Cerrar sesión</button>
          </div>
        </header>

        {notice && <div className="toast">{notice}</div>}

        {page === "dashboard" && (
          <section className="page-content">
            <div className="welcome-banner">
              <div>
                <span className="welcome-tag">PANEL PRINCIPAL</span>
                <h2>¡Bienvenido a POLLO PRO!</h2>
                <p>Administra tus ventas, pedidos y productos desde un solo lugar.</p>
                <button className="banner-button" onClick={() => setPage("pos")}>
                  + Registrar pedido en caja
                </button>
              </div>
              <div className="banner-illustration">🍗</div>
            </div>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-top"><span>Ventas de hoy</span><span className="stat-icon orange">S/</span></div>
                <h2>{money(todayTotal)}</h2>
                <small>{todaySales.length} ventas registradas</small>
              </div>
              <div className="stat-card">
                <div className="stat-top"><span>Total de pedidos</span><span className="stat-icon purple">S/</span></div>
                <h2>{money(ordersTotal)}</h2>
                <small>{sales.filter((sale) => sale.status !== "Cancelado").length} pedidos no cancelados</small>
              </div>
              <div className="stat-card">
                <div className="stat-top"><span>Productos</span><span className="stat-icon green">🍗</span></div>
                <h2>{products.length}</h2>
                <small>{totalUnits} unidades en stock</small>
              </div>
              <div className="stat-card">
                <div className="stat-top"><span>Stock bajo</span><span className="stat-icon red">!</span></div>
                <h2>{lowStock.length}</h2>
                <small>Productos que necesitan reposición</small>
              </div>
            </div>

            <div className="dashboard-grid">
              <div className="panel">
                <div className="panel-heading">
                  <div><h3>Ventas recientes</h3><p>Últimas operaciones registradas</p></div>
                  <button className="text-button" onClick={() => setPage("sales")}>Ver todas</button>
                </div>
                {sales.length === 0 ? (
                  <div className="empty-state"><span>🧾</span><p>Aún no hay ventas registradas.</p></div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Pedido</th><th>Cliente</th><th>Atención</th><th>Total</th></tr></thead>
                      <tbody>
                        {sales.slice(0, 5).map((sale) => (
                          <tr key={sale.id}>
                            <td>#{sale.number}</td>
                            <td>{sale.customer}</td>
                            <td>{sale.service}</td>
                            <td className="amount">{money(sale.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="panel">
                <div className="panel-heading"><div><h3>Alertas de inventario</h3><p>Productos con pocas unidades</p></div></div>
                {lowStock.length === 0 ? (
                  <div className="empty-state"><span>✓</span><p>Todos los productos tienen stock suficiente.</p></div>
                ) : (
                  <div className="stock-alerts">
                    {lowStock.map((product) => (
                      <div className="stock-alert" key={product.id}>
                        <div><strong>{product.name}</strong><small>Stock mínimo: {product.minStock}</small></div>
                        <span className="stock-badge">{product.stock} unidades</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {page === "pos" && (
          <section className="page-content">
            <div className="section-intro">
              <div><h2>Caja · Nuevo pedido</h2><p>Registra el pedido del cliente y envíalo directamente a cocina.</p></div>
            </div>

            <div className="pos-layout">
              <div className="panel product-picker">
                <div className="panel-heading">
                  <div><h3>Menú de productos</h3><p>Selecciona los productos para agregarlos al pedido</p></div>
                </div>
                <div className="product-grid">
                  {products.map((product) => (
                    <button
                      className="product-tile"
                      key={product.id}
                      onClick={() => addToCart(product)}
                      disabled={product.stock <= 0}
                    >
                      <span className="product-emoji">
                        {product.category === "Pollos" ? "🍗" : product.category === "Bebidas" ? "🥤" : "🍟"}
                      </span>
                      <strong>{product.name}</strong>
                      <span className="tile-price">{money(product.price)}</span>
                      <small>Stock: {product.stock}</small>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel order-panel">
                <div className="panel-heading"><div><h3>Detalle del pedido</h3><p>Información de la atención</p></div></div>

                <label>Tipo de atención</label>
                <div className="service-options">
                  {["Mesa", "Para llevar", "Delivery"].map((option) => (
                    <button
                      key={option}
                      className={service === option ? "service-option selected" : "service-option"}
                      onClick={() => setService(option)}
                    >
                      {option === "Mesa" ? "🍽️" : option === "Para llevar" ? "🛍️" : "🛵"}
                      <span>{option}</span>
                    </button>
                  ))}
                </div>

                <label>Nombre del cliente</label>
                <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre del cliente (opcional)" />

                {service === "Mesa" && (
                  <>
                    <label>Número de mesa</label>
                    <input value={table} onChange={(e) => setTable(e.target.value)} placeholder="Ej. 04" />
                  </>
                )}

                {service === "Delivery" && (
                  <>
                    <label>Dirección de entrega</label>
                    <textarea value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Ingresa la dirección del cliente" rows="2" />
                  </>
                )}

                <label>Método de pago</label>
                <select value={payment} onChange={(e) => setPayment(e.target.value)}>
                  <option>Efectivo</option>
                  <option>Yape</option>
                  <option>Plin</option>
                  <option>Tarjeta</option>
                </select>

                <div className="cart-heading"><strong>Productos seleccionados</strong><span>{cart.length} productos</span></div>
                <div className="cart-items">
                  {cart.length === 0 ? (
                    <div className="cart-empty">Tu pedido está vacío. Selecciona productos del menú.</div>
                  ) : cart.map((item) => (
                    <div className="cart-item" key={item.id}>
                      <div className="cart-item-info"><strong>{item.name}</strong><small>{money(item.price)} c/u</small></div>
                      <input
                        className="quantity-input"
                        type="number"
                        min="1"
                        max={products.find((p) => p.id === item.id)?.stock || 1}
                        value={item.quantity}
                        onChange={(e) => changeQuantity(item.id, e.target.value)}
                      />
                      <strong>{money(item.price * item.quantity)}</strong>
                      <button className="remove-button" onClick={() => removeFromCart(item.id)}>×</button>
                    </div>
                  ))}
                </div>

                <div className="total-line"><span>Total a pagar</span><strong>{money(cartTotal)}</strong></div>
                <button className="primary-button full-button" onClick={finishSale}>Registrar venta</button>
                <button className="secondary-button full-button" onClick={() => setCart([])}>Vaciar pedido</button>
              </div>
            </div>
          </section>
        )}

        {page === "kitchen" && (
          <section className="page-content">
            <div className="section-intro">
              <div><h2>Panel de cocina</h2><p>Pedidos enviados por caja para preparar.</p></div>
              <div className="kitchen-total"><span>Total de pedidos no cancelados</span><strong>{money(ordersTotal)}</strong></div>
            </div>
            <div className="kitchen-summary">
              <div className="kitchen-count"><span>Pendientes</span><strong>{sales.filter((sale) => sale.status === "Pendiente").length}</strong></div>
              <div className="kitchen-count"><span>En preparación</span><strong>{sales.filter((sale) => sale.status === "En preparación").length}</strong></div>
              <div className="kitchen-count"><span>Listos</span><strong>{sales.filter((sale) => sale.status === "Listo").length}</strong></div>
            </div>
            {pendingOrders.length === 0 ? (
              <div className="panel empty-state"><span>🍽️</span><p>No hay pedidos pendientes de preparación.</p></div>
            ) : (
              <div className="kitchen-grid">
                {pendingOrders.map((sale) => (
                  <article className="panel kitchen-order" key={sale.id}>
                    <div className="kitchen-order-head"><div><span className="order-number">PEDIDO #{sale.number}</span><h3>{sale.customer || "Cliente general"}</h3></div><span className={`kitchen-status ${sale.status === "Pendiente" ? "waiting" : "cooking"}`}>{sale.status}</span></div>
                    <p className="kitchen-order-meta">{sale.service}{sale.table ? ` · Mesa ${sale.table}` : ""}{sale.address ? ` · ${sale.address}` : ""}</p>
                    <p className="kitchen-order-meta">{new Date(sale.date).toLocaleString("es-PE")}</p>
                    <div className="kitchen-items">
                      {(sale.items || []).map((item, index) => <div className="kitchen-item" key={`${sale.id}-${item.id}-${index}`}><strong>{item.quantity} ×</strong><span>{item.name}</span></div>)}
                    </div>
                    {sale.notes && <p className="kitchen-notes">Nota: {sale.notes}</p>}
                    <div className="kitchen-order-foot"><strong>{money(sale.total)}</strong>
                      {sale.status === "Pendiente" ? <button className="primary-button" onClick={() => updateSaleStatus(sale.id, "En preparación")}>Iniciar preparación</button> : <button className="primary-button" onClick={() => updateSaleStatus(sale.id, "Listo")}>Marcar como listo</button>}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {page === "products" && (
          <section className="page-content">
            <div className="section-intro">
              <div><h2>Productos e inventario</h2><p>Administra el menú y las unidades disponibles de POLLO PRO.</p></div>
            </div>

            <div className="product-management">
              <div className="panel form-panel">
                <div className="panel-heading"><div><h3>{editingId ? "Editar producto" : "Agregar producto"}</h3><p>Registra los datos del producto terminado</p></div></div>
                <form onSubmit={saveProduct}>
                  <label>Nombre del producto</label>
                  <input required value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} placeholder="Ej. Combo familiar" />
                  <label>Categoría</label>
                  <select value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}>
                    <option>Pollos</option><option>Combos</option><option>Complementos</option><option>Bebidas</option><option>Otros</option>
                  </select>
                  <div className="form-two-columns">
                    <div><label>Precio (S/)</label><input required type="number" min="0.01" step="0.01" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} placeholder="0.00" /></div>
                    <div><label>Stock disponible</label><input required type="number" min="0" step="1" value={productForm.stock} onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })} placeholder="0" /></div>
                  </div>
                  <label>Alerta de stock mínimo</label>
                  <input type="number" min="0" value={productForm.minStock} onChange={(e) => setProductForm({ ...productForm, minStock: e.target.value })} />
                  <button className="primary-button full-button" type="submit">{editingId ? "Guardar cambios" : "Agregar producto"}</button>
                  {editingId !== null && <button type="button" className="secondary-button full-button" onClick={resetProductForm}>Cancelar edición</button>}
                </form>
              </div>

              <div className="panel inventory-panel">
                <div className="panel-heading"><div><h3>Inventario actual</h3><p>Productos terminados disponibles para la venta</p></div><span className="count-pill">{products.length} productos</span></div>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Producto</th><th>Categoría</th><th>Precio</th><th>Stock</th><th>Estado</th><th>Acciones</th></tr></thead>
                    <tbody>
                      {products.map((product) => (
                        <tr key={product.id}>
                          <td><strong>{product.name}</strong></td>
                          <td>{product.category}</td>
                          <td>{money(product.price)}</td>
                          <td>{product.stock}</td>
                          <td><span className={product.stock <= product.minStock ? "badge-low" : "badge-ok"}>{product.stock <= product.minStock ? "Stock bajo" : "Disponible"}</span></td>
                          <td><div className="action-buttons"><button onClick={() => editProduct(product)}>Editar</button><button className="delete-action" onClick={() => deleteProduct(product.id)}>Eliminar</button></div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>
        )}

        {page === "sales" && (
          <section className="page-content">
            <div className="section-intro">
              <div><h2>Ventas y pedidos</h2><p>Consulta las operaciones registradas y actualiza el estado de los pedidos.</p></div>
              <button className="primary-button" onClick={() => setPage("pos")}>+ Nuevo pedido</button>
            </div>

            <div className="panel">
              {sales.length === 0 ? (
                <div className="empty-state"><span>🧾</span><p>No hay ventas registradas todavía.</p><button className="primary-button" onClick={() => setPage("pos")}>Registrar primera venta</button></div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Pedido</th><th>Fecha</th><th>Cliente</th><th>Atención</th><th>Productos</th><th>Pago</th><th>Total</th><th>Estado</th></tr></thead>
                    <tbody>
                      {sales.map((sale) => (
                        <tr key={sale.id}>
                          <td><strong>#{sale.number}</strong></td>
                          <td>{new Date(sale.date).toLocaleString("es-PE")}</td>
                          <td>{sale.customer}</td>
                          <td>{sale.service}{sale.table ? ` · Mesa ${sale.table}` : ""}</td>
                          <td>{sale.items.map((item) => `${item.name} x${item.quantity}`).join(", ")}</td>
                          <td>{sale.payment}</td>
                          <td className="amount">{money(sale.total)}</td>
                          <td>
                            <select className="status-select" value={sale.status} onChange={(e) => updateSaleStatus(sale.id, e.target.value)}>
                              <option>Pendiente</option><option>En preparación</option><option>Listo</option><option>Cancelado</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {page === "reports" && (
          <section className="page-content">
            <div className="section-intro">
              <div><h2>Reportes de ventas</h2><p>Resumen de ingresos y productos más vendidos.</p></div>
              <button className="primary-button" onClick={exportSales}>↓ Exportar Excel / CSV</button>
            </div>

            <div className="stats-grid">
              <div className="stat-card"><div className="stat-top"><span>Total de pedidos</span><span className="stat-icon orange">S/</span></div><h2>{money(ordersTotal)}</h2><small>No incluye pedidos cancelados</small></div>
              <div className="stat-card"><div className="stat-top"><span>Número de ventas</span><span className="stat-icon purple">▤</span></div><h2>{sales.length}</h2><small>Pedidos registrados</small></div>
              <div className="stat-card"><div className="stat-top"><span>Ventas de hoy</span><span className="stat-icon green">✓</span></div><h2>{money(todayTotal)}</h2><small>{todaySales.length} operaciones</small></div>
            </div>

            <div className="panel report-panel">
              <div className="panel-heading"><div><h3>Productos más vendidos</h3><p>Cantidad acumulada según las ventas registradas</p></div></div>
              {bestSelling.length === 0 ? <div className="empty-state"><p>Aún no hay información suficiente para generar este reporte.</p></div> : (
                <div className="ranking-list">
                  {bestSelling.map(([name, quantity], index) => (
                    <div className="ranking-row" key={name}>
                      <span className="ranking-number">{index + 1}</span>
                      <strong>{name}</strong>
                      <div className="ranking-bar"><span style={{ width: `${(quantity / bestSelling[0][1]) * 100}%` }}></span></div>
                      <b>{quantity} vendidos</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="footer">
          <span>© {new Date().getFullYear()} POLLO PRO</span>
          <span>Sistema de ventas e inventario</span>
        </footer>
      </main>
    </div>
  );
}


export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);


useEffect(() => {
  let unsubscribe;
  let active = true;

  async function prepareAuth() {
    try {
      // La sesión solo se conserva mientras la página esté abierta.
      await setPersistence(auth, inMemoryPersistence);

      // Cierra cualquier sesión anterior al abrir la aplicación.
      await signOut(auth);
    } catch (error) {
      console.error("Error preparando el acceso:", error);
    }

    if (!active) return;

    unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (!active) return;

      setUser(currentUser);
      setCheckingAuth(false);
    });
  }

  prepareAuth();

  return () => {
    active = false;
    if (unsubscribe) unsubscribe();
  };
}, []);


  async function handleLogin(event) {
    event.preventDefault();
    setLoginError("");
    setLoggingIn(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      console.error(error);
      setLoginError("No se pudo iniciar sesión. Verifica tu correo y contraseña.");
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await signOut(auth);
  }

  if (checkingAuth) {
    return <div className="auth-screen"><div className="auth-card"><div className="auth-logo">🍗</div><h1>POLLO PRO</h1><p>Verificando acceso...</p><div className="loading-spinner" /></div></div>;
  }

  if (!user) {
    return (
      <div className="auth-screen">
        <form className="auth-card" onSubmit={handleLogin}>
          <div className="auth-logo">🍗</div>
          <p className="auth-eyebrow">SISTEMA DE GESTIÓN</p>
          <h1>POLLO PRO</h1>
          <p className="auth-description">Inicia sesión para administrar ventas e inventario.</p>
          <label htmlFor="login-email">Correo electrónico</label>
          <input id="login-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@ejemplo.com" />
          <label htmlFor="login-password">Contraseña</label>
          <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Ingresa tu contraseña" />
          {loginError && <div className="auth-error">{loginError}</div>}
          <button className="primary-button full-button" type="submit" disabled={loggingIn}>{loggingIn ? "Ingresando..." : "Iniciar sesión"}</button>
        </form>
      </div>
    );
  }

  return <PolleriaApp user={user} onLogout={handleLogout} />;
}
