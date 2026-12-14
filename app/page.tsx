import type { Metadata } from "next";
import { Home } from "./home-page";

// The landing page is client rendered, so its metadata lives here. Title,
// description and Open Graph come from the root layout.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default Home;
