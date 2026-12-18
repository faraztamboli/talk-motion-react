import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Alert, AutoComplete, Avatar, Button, Input, List, Select, Space, Typography } from "antd";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import AccessibleModal from "../../components/accessibility/AccessibleModal";
import { UserAddOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { initials } from "./boardLogic";
import { useLazyFindBoardPeopleQuery, useListBoardMembersQuery, useSetBoardMemberMutation } from "./signBoardApi";
import { useNotices } from "../../components/accessibility/notices";

function Person({ name, username, photo }) {
  return (
    <Space>
      <Avatar src={photo || undefined}>{initials(name)}</Avatar>
      <span>
        <strong>{name}</strong>
        <Typography.Text type="secondary" className="tm-board-username">
          {" "}
          {username}
        </Typography.Text>
      </span>
    </Space>
  );
}

Person.propTypes = { name: PropTypes.string, username: PropTypes.string, photo: PropTypes.string };

/**
 * Admins: who may use the board. Experts record and approve signs; admins also add people.
 * Find someone by name, username or e-mail and add them in one click.
 */
export default function PeopleModal({ open, onClose, me }) {
  const { t } = useTranslation();
  const { data, isFetching } = useListBoardMembersQuery(undefined, { skip: !open });
  const [find, found] = useLazyFindBoardPeopleQuery();
  const [setMember, setState] = useSetBoardMemberMutation();
  const [query, setQuery] = useState("");
  const [messageApi, holder] = useNotices();
  const members = data?.members || [];
  const memberNames = useMemo(() => new Set(members.map((m) => m.username)), [members]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return undefined;
    const timer = setTimeout(() => find(q), 250);
    return () => clearTimeout(timer);
  }, [query, find]);

  const change = async (username, role, done) => {
    const res = await setMember({ username, role });
    if (res.error) messageApi.error(res.error.message);
    else if (done) messageApi.success(done);
  };

  const options = (found.data?.people || [])
    .filter((p) => !memberNames.has(p.username))
    .map((p) => ({ value: p.username, label: <Person {...p} />, person: p }));

  return (
    <AccessibleModal
      open={open}
      onCancel={onClose}
      footer={<Button onClick={onClose}>{t("common.done", "Done")}</Button>}
      title={t("signBoard.people.title", "Who can record signs")}
      width={620}
    >
      {holder}
      <Alert
        type="info"
        showIcon
        className="tm-board-people-note"
        message={t("signBoard.people.note", "Experts can record signs and approve ready-made ones. Admins can also add and remove people.")}
      />
      <label className="tm-board-people-add" htmlFor="tm-board-people-search">
        <span>{t("signBoard.people.addLabel", "Add a sign expert")}</span>
        <AutoComplete
          id="tm-board-people-search"
          value={query}
          options={options}
          onSearch={setQuery}
          onChange={setQuery}
          onSelect={(username, option) => {
            setQuery("");
            change(username, "expert", t("signBoard.people.added", "{{name}} can now record signs.", { name: option.person.name }));
          }}
          notFoundContent={query.trim().length >= 2 && !found.isFetching ? t("signBoard.people.noOne", "No one found with that name.") : null}
          className="tm-board-people-search"
        >
          <Input
            size="large"
            prefix={<UserAddOutlined />}
            placeholder={t("signBoard.people.searchPlaceholder", "Type a name, username or e-mail")}
          />
        </AutoComplete>
      </label>
      <List
        loading={isFetching || setState.isLoading}
        dataSource={members}
        renderItem={(m) => (
          <List.Item
            actions={[
              <Select
                key="role"
                value={m.role}
                onChange={(role) => change(m.username, role)}
                aria-label={t("signBoard.people.roleAria", "Role of {{name}}", { name: m.name })}
                options={[
                  { value: "expert", label: t("signBoard.people.expert", "Expert") },
                  { value: "admin", label: t("signBoard.people.admin", "Admin") },
                ]}
              />,
              <AccessibleConfirm
                key="remove"
                title={t("signBoard.people.removeConfirm", "Remove {{name}} from the board?", { name: m.name })}
                okText={t("signBoard.people.remove", "Remove")}
                cancelText={t("common.cancel", "Cancel")}
                onConfirm={() => change(m.username, null)}
                disabled={m.username === me}
              >
                <Button type="link" danger disabled={m.username === me}>
                  {t("signBoard.people.remove", "Remove")}
                </Button>
              </AccessibleConfirm>,
            ]}
          >
            <Person {...m} />
          </List.Item>
        )}
      />
    </AccessibleModal>
  );
}

PeopleModal.propTypes = { open: PropTypes.bool, onClose: PropTypes.func.isRequired, me: PropTypes.string };
