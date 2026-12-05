CREATE FUNCTION h105_OrderEta (@order_id INT)
RETURNS TABLE
AS
RETURN
(
    SELECT s.suborder_id,
           CASE
               WHEN s.status IN ('Delivered', 'Cancelled') THEN NULL
               WHEN d.picked_up_at IS NOT NULL
                   THEN DATEADD(MINUTE,
                                CASE WHEN zp.avg_tracking_time BETWEEN 1 AND 120 THEN CAST(zp.avg_tracking_time AS INT)
                                     ELSE b.expected_delivery_time END,
                                d.picked_up_at)
               ELSE DATEADD(MINUTE, b.expected_delivery_time, o.order_date)
           END AS estimated_arrival
    FROM SubOrder s
    JOIN Orders o ON o.order_id = s.order_id
    JOIN Business b ON b.business_id = s.business_id
    LEFT JOIN Delivery d ON d.suborder_id = s.suborder_id
    LEFT JOIN ZoneDeliveryPerformance zp ON zp.zone_id = o.zone_id
    WHERE s.order_id = @order_id
);
GO

CREATE FUNCTION h105_IsEmailTaken (@email VARCHAR(100))
RETURNS BIT
AS
BEGIN
    RETURN CASE WHEN EXISTS (SELECT 1 FROM Users WHERE email = @email) THEN 1 ELSE 0 END;
END;
GO

CREATE FUNCTION h105_PartnerIncomingOrders (@partner_id INT)
RETURNS TABLE
AS
RETURN
(
    SELECT s.suborder_id,
           s.order_id,
           o.order_date,
           s.status,
           s.total_price,
           cu.first_name AS customer_first_name,
           a.description AS address_description,
           ru.first_name + ' ' + ru.last_name AS rider_name,
           d.assigned_at,
           d.picked_up_at,
           d.delivered_at
    FROM SubOrder s
    JOIN Business b ON b.business_id = s.business_id AND b.partner_id = @partner_id
    JOIN Orders o ON o.order_id = s.order_id
    JOIN Cart c ON c.cart_id = o.cart_id
    JOIN Users cu ON cu.user_id = c.customer_id
    JOIN Address a ON a.address_id = c.address_id
    LEFT JOIN Delivery d ON d.suborder_id = s.suborder_id
    LEFT JOIN Users ru ON ru.user_id = d.rider_id
);
GO

CREATE FUNCTION h105_PartnerIncomingItems (@partner_id INT)
RETURNS TABLE
AS
RETURN
(
    SELECT s.suborder_id,
           p.name AS product_name,
           ci.quantity,
           ci.notes
    FROM SubOrder s
    JOIN Business b ON b.business_id = s.business_id AND b.partner_id = @partner_id
    JOIN Orders o ON o.order_id = s.order_id
    JOIN CartItem ci ON ci.cart_id = o.cart_id
    JOIN Product p ON p.product_id = ci.product_id AND p.business_id = s.business_id
);
GO

CREATE FUNCTION h105_MyFavoriteBusinesses (@customer_id INT)
RETURNS TABLE
AS
RETURN
(
    SELECT business_id FROM Favorite_Business WHERE customer_id = @customer_id
);
GO
