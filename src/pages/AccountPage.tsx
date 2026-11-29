import { Navigate } from "react-router-dom";

/** /account is unlinked. The SPA redirects to the generator. */
export default function AccountPage() {
  return <Navigate to="/" replace />;
}
