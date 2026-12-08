import { Route, Routes, Link } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useApp } from "./app/AppContext";
import { Landing } from "./pages/Landing";
import { Dashboard } from "./pages/Dashboard";
import { Shop } from "./pages/Shop";
import { ItemPage } from "./pages/Item";
import { PlanPage } from "./pages/Plan";
import { Sell } from "./pages/Sell";
import { AccountPage } from "./pages/Account";
import { Empty } from "./components/ui";
import { How } from "./pages/How";
import { Faq } from "./pages/Faq";
import { Docs } from "./pages/Docs";
import { Spec } from "./pages/Spec";

function Home() {
  const { me } = useApp();
  return me ? <Dashboard /> : <Landing />;
}

export function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/shop" element={<Shop />} />
        <Route path="/item/:id" element={<ItemPage />} />
        <Route path="/plan/:id" element={<PlanPage />} />
        <Route path="/sell" element={<Sell />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/how" element={<How />} />
        <Route path="/faq" element={<Faq />} />
        <Route path="/docs" element={<Docs />} />
        <Route path="/spec" element={<Spec />} />
        <Route
          path="*"
          element={
            <Empty title="There's nothing at this address" action={<Link className="btn-primary" to="/">Go home</Link>}>
              The link may be old. Plans and items keep their numbers, so try the shop.
            </Empty>
          }
        />
      </Routes>
    </Layout>
  );
}
