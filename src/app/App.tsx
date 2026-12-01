import { Navigate, createHashRouter, RouterProvider } from "react-router-dom";
import { AppLayout } from "./AppLayout";
import CategoriesPage from "@/features/categories/CategoriesPage";
import DashboardPage from "@/features/dashboard/DashboardPage";
import PrintPage from "@/features/planner/PrintPage";
import FigureDetailPage from "@/features/figures/FigureDetailPage";
import FigureEditorPage from "@/features/figures/FigureEditorPage";
import FiguresPage from "@/features/figures/FiguresPage";
import PlannerListPage from "@/features/planner/PlannerListPage";
import WorkflowPage from "@/features/planner/WorkflowPage";
import SettingsPage from "@/features/settings/SettingsPage";

const router = createHashRouter([
  { path: "/print/planner/:id", element: <PrintPage /> },
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: "dashboard", element: <DashboardPage /> },
      { path: "figures", element: <FiguresPage /> },
      { path: "figures/new", element: <FigureEditorPage /> },
      { path: "figures/:id", element: <FigureDetailPage /> },
      { path: "figures/:id/edit", element: <FigureEditorPage /> },
      { path: "planner", element: <PlannerListPage /> },
      { path: "planner/:id", element: <WorkflowPage /> },
      { path: "categories", element: <CategoriesPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "*", element: <Navigate to="/dashboard" replace /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
