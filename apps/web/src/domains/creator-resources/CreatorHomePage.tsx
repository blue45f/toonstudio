import { Navigate, useLocation } from "react-router-dom";
import { CreatorHomeExperience } from "../marketing/public/creator-home-experience";
import { creatorSectionFromHash } from "../marketing/public/creator-home-navigation";
import { HomeGlobalPlazaSpotlight } from "./HomeGlobalPlazaSpotlight";

/** Public front door. Historical introduction anchors keep their documented destination. */
export function CreatorHomePage() {
  const { hash } = useLocation();
  if (creatorSectionFromHash(hash)) return <Navigate to={{ pathname: "/about/studio", hash }} replace />;
  return (
    <>
      <CreatorHomeExperience />
      <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6">
        <HomeGlobalPlazaSpotlight />
      </div>
    </>
  );
}
