import { useNavigate } from "react-router-dom";
import { useInvalidateLibrary } from "@/app/queries";
import { useServices } from "@/app/services";
import { useNotify } from "@/app/notify";

export function useFigureActions() {
  const { service } = useServices();
  const invalidate = useInvalidateLibrary();
  const notify = useNotify();
  const navigate = useNavigate();

  return {
    async toggleFavorite(id: string, value: boolean) {
      try {
        await service.setFavorite(id, value);
        await invalidate();
      } catch (e) {
        notify.error(e, "Favorit konnte nicht geändert werden");
      }
    },
    async duplicate(id: string) {
      try {
        const newId = await service.duplicate(id);
        await invalidate();
        notify.success("Figur dupliziert – die Kopie wird jetzt bearbeitet");
        navigate(`/figures/${newId}/edit`);
      } catch (e) {
        notify.error(e, "Duplizieren fehlgeschlagen");
      }
    },
    async remove(id: string) {
      await service.remove(id);
      await invalidate();
      notify.success("Figur gelöscht");
    },
  };
}
