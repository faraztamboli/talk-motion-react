import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Card, Empty, Modal, Space, Table, Tag, Typography } from "antd";
import { CreditCardOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import MetaDecorator from "../../components/MetaDecorator";
import { rpcErrorMessage } from "../../api/rpc";
import {
  useCancelPurchaseMutation,
  useGetBillingPortalUrlMutation,
  useGetPaymentConfigQuery,
  useListMyPurchasesQuery,
  useResumePurchaseMutation,
} from "./storeApi";
import { formatPrice } from "./money";
import TestModeNotice from "./TestModeNotice";
import "../models/models.css";
import "./store.css";
import { useNotices } from "../../components/accessibility/notices";
import confirmDialog from "../../components/accessibility/confirmDialog";

const STATUS = {
  active: { color: "success", label: "Active" },
  ending: { color: "warning", label: "Ending" },
  problem: { color: "error", label: "Payment problem" },
  pending: { color: "processing", label: "Payment pending" },
  inactive: { color: "default", label: "Ended" },
};

const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");

/** The tag to show: a paid item can be renewing, ending (cancelled, still usable) or behind on payment. */
export function displayStatus(p) {
  if (p.status === "active" && p.payment_problem) return "problem";
  if (p.status === "active" && p.ends_at) return "ending";
  return p.status;
}

export default function PurchasesPage() {
  const { t } = useTranslation();
  const { data: purchases = [], error, isLoading, refetch } = useListMyPurchasesQuery();
  const { data: config } = useGetPaymentConfigQuery();
  const [cancelPurchase] = useCancelPurchaseMutation();
  const [resumePurchase] = useResumePurchaseMutation();
  const [getPortal, portalState] = useGetBillingPortalUrlMutation();
  const [busy, setBusy] = useState(null); // product_id being changed
  const [messageApi, holder] = useNotices();
  const [modal, modalHolder] = Modal.useModal();
  const paidBefore = purchases.some((p) => p.stripe_subscription_id);

  const openPortal = async () => {
    try {
      const { url } = await getPortal(window.location.href).unwrap();
      window.location.assign(url);
    } catch (err) {
      messageApi.error(rpcErrorMessage(err, t("store.portalFailed", "The payment page couldn't open. Please try again.")));
    }
  };

  const cancel = (p) => {
    const renewing = p.status === "active" && p.renews_at;
    confirmDialog(modal, {
      title: t("store.cancelTitle", "Cancel “{{name}}”?", { name: p.name }),
      content: renewing
        ? t("store.cancelBodyRenewing", "You won't be charged again. You can keep using it until {{date}}, and change your mind before then.", {
            date: day(p.renews_at),
          })
        : p.status === "pending"
        ? t("store.cancelBodyPending", "This checkout wasn't paid. Cancelling it means you won't be charged for it.")
        : t("store.cancelBody", "You'll stop being charged and lose access to it. You can buy it again later."),
      okText: t("store.cancelOk", "Cancel subscription"),
      okButtonProps: { danger: true },
      cancelText: t("store.keep", "Keep it"),
      onOk: async () => {
        setBusy(p.product_id);
        try {
          const res = await cancelPurchase(p.product_id).unwrap();
          messageApi.success(
            res?.status === "ending"
              ? t("store.cancelledUntil", "Cancelled. You can keep using it until {{date}}.", { date: day(res.ends_at) })
              : t("store.cancelled", "Cancelled.")
          );
        } catch (err) {
          messageApi.error(rpcErrorMessage(err));
        } finally {
          setBusy(null);
        }
      },
    });
  };

  const resume = async (p) => {
    setBusy(p.product_id);
    try {
      await resumePurchase(p.product_id).unwrap();
      messageApi.success(t("store.resumed", "Done. It will keep renewing."));
    } catch (err) {
      messageApi.error(rpcErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const columns = [
    {
      title: t("store.item", "Item"),
      dataIndex: "name",
      render: (name, p) => (p.model_id ? <Link to={`/models/${p.model_id}`}>{name}</Link> : name),
    },
    {
      title: t("store.price", "Price"),
      key: "price",
      render: (_, p) => formatPrice(p.price, p.currency, p.interval),
    },
    {
      title: t("store.since", "Since"),
      dataIndex: "purchased_at",
      responsive: ["md"],
      render: (v) => (v ? new Date(v).toLocaleDateString() : "–"),
    },
    {
      title: t("store.status", "Status"),
      key: "status",
      render: (_, p) => {
        const s = displayStatus(p);
        return (
          <Space direction="vertical" size={0}>
            <Tag color={STATUS[s]?.color}>{t(`store.statusLabel.${s}`, STATUS[s]?.label || s)}</Tag>
            {s === "active" && p.renews_at && (
              <Typography.Text type="secondary" className="tm-help">
                {t("store.renewsOn", "Renews {{date}}", { date: day(p.renews_at) })}
              </Typography.Text>
            )}
            {s === "ending" && (
              <Typography.Text type="secondary" className="tm-help">
                {t("store.endsOn", "Yours until {{date}}", { date: day(p.ends_at) })}
              </Typography.Text>
            )}
            {s === "problem" && (
              <Typography.Text type="danger" className="tm-help">
                {t("store.problemHint", "The last payment failed. Update your card to keep it.")}
              </Typography.Text>
            )}
            {s === "pending" && (
              <Link to="/store/cart" className="tm-help">
                {t("store.finishPaying", "Finish paying")}
              </Link>
            )}
          </Space>
        );
      },
    },
    {
      key: "actions",
      align: "right",
      render: (_, p) => (
        <Space wrap>
          {p.can_resume && (
            <Button size="small" type="primary" onClick={() => resume(p)} loading={busy === p.product_id}>
              {t("store.resume", "Keep it")}
            </Button>
          )}
          {displayStatus(p) === "problem" && (
            <Button size="small" onClick={openPortal} loading={portalState.isLoading}>
              {t("store.updateCard", "Update card")}
            </Button>
          )}
          {p.can_cancel && (
            <Button size="small" danger onClick={() => cancel(p)} loading={busy === p.product_id}>
              {t("store.cancel", "Cancel")}
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="tm-page">
      {holder}
      {modalHolder}
      <MetaDecorator title={t("store.purchasesTitle", "My purchases")} description={t("store.purchasesTitle", "My purchases")} />
      <div className="tm-page-head">
        <Typography.Title level={1} className="tm-page-title">
          {t("store.purchasesTitle", "My purchases")}
        </Typography.Title>
        {paidBefore && config?.enabled && (
          <Button icon={<CreditCardOutlined />} onClick={openPortal} loading={portalState.isLoading}>
            {t("store.manageBilling", "Card and receipts")}
          </Button>
        )}
      </div>
      <TestModeNotice config={paidBefore ? config : null} />
      {error && (
        <Alert type="error" showIcon message={rpcErrorMessage(error)} action={<Button onClick={refetch}>{t("common.tryAgain", "Try again")}</Button>} />
      )}
      <Card className="tm-block">
        <Table
          rowKey={(p) => `${p.product_id}`}
          columns={columns}
          dataSource={purchases}
          loading={isLoading}
          pagination={purchases.length > 20 ? { pageSize: 20 } : false}
          scroll={{ x: 520 }}
          locale={{
            emptyText: (
              <Empty description={t("store.noPurchases", "You haven't bought anything yet.")}>
                <Link to="/store/models">
                  <Button type="primary">{t("store.browse", "Browse the store")}</Button>
                </Link>
              </Empty>
            ),
          }}
        />
      </Card>
    </div>
  );
}
