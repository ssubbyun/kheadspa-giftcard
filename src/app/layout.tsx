import type { Metadata } from "next";
import "./globals.css";

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://gift.kheadspawellness.com").replace(/\/+$/, "");
const IS_INDEXABLE = process.env.NEXT_PUBLIC_APP_ENV !== "staging";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: "Digital Gift Cards | K-headspa & wellness",
  description:
    "Gift a restorative Korean head spa ritual in Manhattan, Norwood, and Fort Lee. Enjoy limited-time holiday promotion with no expiration date. Powered by Stripe.",
  applicationName: "K-headspa & wellness",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: IS_INDEXABLE,
    follow: IS_INDEXABLE,
    googleBot: {
      index: IS_INDEXABLE,
      follow: IS_INDEXABLE,
      "max-image-preview": "large",
    },
  },
  openGraph: {
    title: "Digital Gift Cards | K-headspa & wellness",
    description: "20% OFF Holiday Gift Cards — Never Expires across all locations.",
    siteName: "K-headspa & wellness",
    type: "website",
    url: "/",
    images: [
      {
        url: "https://kheadspawellness.com/og/en.png",
        width: 1200,
        height: 630,
        alt: "K-headspa & wellness Digital Gift Cards",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Digital Gift Cards | K-headspa & wellness",
    description: "20% OFF Holiday Gift Cards — Never Expires across all locations.",
    images: ["https://kheadspawellness.com/og/en.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full flex flex-col bg-[#fff8f5] text-[#201b16] antialiased selection:bg-[#ffdea5] selection:text-[#061910]">
        {children}
      </body>
    </html>
  );
}
