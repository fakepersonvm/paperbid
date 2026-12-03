// Typefaces for the public pages, self-hosted by next/font (the CSP allows no third-party font origin).
// Libre Caslon Display sets the headlines and Libre Caslon Text the long copy, the faces of 1960s print
// advertising; Work Sans in thin, wide-tracked capitals is Brayden Cruz's Genesist Labs voice (wordmark,
// navigation, folios, buttons).
import { Libre_Caslon_Display, Libre_Caslon_Text, Work_Sans } from "next/font/google";

export const caslonDisplay = Libre_Caslon_Display({ subsets: ["latin"], weight: "400", variable: "--font-ad-display", display: "swap" });
export const caslonText = Libre_Caslon_Text({ subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"], variable: "--font-ad-text", display: "swap" });
export const workSans = Work_Sans({ subsets: ["latin"], weight: ["300", "400", "500", "600"], variable: "--font-ad-caps", display: "swap" });
