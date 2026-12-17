const express = require('express');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const crypto = require('crypto');
const cors = require('cors');
const PDFDocument = require('pdfkit');

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

// Подключение к БД
const db = new sqlite3.Database('./database/book_online.db', (err) => {
    if (err) {
        console.log('❌ Ошибка подключения к БД:', err.message);
    } else {
        console.log('✅ Подключено к SQLite базе данных');
        initDatabase();
    }
});

// Хеширование пароля с помощью PBKDF2
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const iterations = 100000;
    const keyLength = 64;
    const hash = crypto.pbkdf2Sync(password, salt, iterations, keyLength, 'sha256').toString('hex');
    return { hash, salt };
}

// Проверка пароля
function verifyPassword(password, storedHash, storedSalt) {
    const hash = crypto.pbkdf2Sync(password, storedSalt, 100000, 64, 'sha256').toString('hex');
    return hash === storedHash;
}

// Инициализация базы данных
function initDatabase() {
    db.serialize(() => {
        // Таблица ролей
        db.run(`
            CREATE TABLE IF NOT EXISTS roles (
                role_id INTEGER PRIMARY KEY AUTOINCREMENT,
                role_name TEXT UNIQUE NOT NULL,
                role_description TEXT
            )
        `);

        // Таблица пользователей
        db.run(`
            CREATE TABLE IF NOT EXISTS users (
                user_id INTEGER PRIMARY KEY AUTOINCREMENT,
                login TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                first_name TEXT NOT NULL,
                last_name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                phone TEXT,
                address TEXT,
                role_id INTEGER NOT NULL,
                is_active INTEGER DEFAULT 1,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (role_id) REFERENCES roles(role_id)
            )
        `);

        // Таблица книг
        db.run(`
            CREATE TABLE IF NOT EXISTS books (
                book_id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                author TEXT NOT NULL,
                isbn TEXT UNIQUE,
                price REAL NOT NULL,
                quantity INTEGER DEFAULT 0,
                description TEXT,
                category TEXT,
                cover_image TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Таблица заказов
        db.run(`
            CREATE TABLE IF NOT EXISTS orders (
                order_id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_number TEXT UNIQUE,
                user_id INTEGER,
                total_amount REAL NOT NULL,
                status TEXT DEFAULT 'новый',
                shipping_address TEXT,
                payment_method TEXT,
                notes TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(user_id)
            )
        `);

        // Таблица элементов заказа
        db.run(`
            CREATE TABLE IF NOT EXISTS order_items (
                item_id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id INTEGER,
                book_id INTEGER,
                quantity INTEGER NOT NULL,
                price REAL NOT NULL,
                FOREIGN KEY (order_id) REFERENCES orders(order_id),
                FOREIGN KEY (book_id) REFERENCES books(book_id)
            )
        `);

        // Таблица уведомлений
        db.run(`
            CREATE TABLE IF NOT EXISTS notifications (
                notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                type TEXT DEFAULT 'info',
                is_read INTEGER DEFAULT 0,
                related_id INTEGER,
                related_type TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(user_id)
            )
        `);
// Таблица корзины
db.run(`
    CREATE TABLE IF NOT EXISTS cart_items (
        cart_item_id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        book_id INTEGER NOT NULL,
        quantity INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(user_id),
        FOREIGN KEY (book_id) REFERENCES books(book_id),
        UNIQUE(user_id, book_id)
    )
`);
        // Таблица складских операций
        db.run(`
            CREATE TABLE IF NOT EXISTS warehouse_operations (
                operation_id INTEGER PRIMARY KEY AUTOINCREMENT,
                book_id INTEGER NOT NULL,
                quantity INTEGER NOT NULL,
                operation_type TEXT NOT NULL,
                reason TEXT,
                notes TEXT,
                user_id INTEGER,
                order_id INTEGER,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (book_id) REFERENCES books(book_id),
                FOREIGN KEY (user_id) REFERENCES users(user_id),
                FOREIGN KEY (order_id) REFERENCES orders(order_id)
            )
        `);

        // Добавляем роли
        db.run(`INSERT OR IGNORE INTO roles (role_name, role_description) VALUES ('Директор', 'Суперадминистратор системы')`);
        db.run(`INSERT OR IGNORE INTO roles (role_name, role_description) VALUES ('Менеджер', 'Администратор с ограниченными правами')`);
        db.run(`INSERT OR IGNORE INTO roles (role_name, role_description) VALUES ('Клиент', 'Пользователь системы')`);
        db.run(`INSERT OR IGNORE INTO roles (role_name, role_description) VALUES ('Складской работник', 'Работник склада, отвечает за учет и отгрузку товаров')`);

        // Проверяем и добавляем тестовых пользователей
        setTimeout(() => {
            // Директор
            const directorHash = hashPassword('admin123');
            db.get('SELECT * FROM users WHERE login = ?', ['director'], (err, row) => {
                if (!row) {
                    db.run(
                        `INSERT INTO users (login, password_hash, salt, first_name, last_name, email, role_id) 
                         VALUES (?, ?, ?, ?, ?, ?, 
                         (SELECT role_id FROM roles WHERE role_name = 'Директор'))`,
                        ['director', directorHash.hash, directorHash.salt, 'Иван', 'Иванов', 'director@bookonline.ru']
                    );
                    console.log('✅ Директор создан: director / admin123');
                }
            });

            // Менеджер
            const managerHash = hashPassword('manager123');
            db.get('SELECT * FROM users WHERE login = ?', ['manager'], (err, row) => {
                if (!row) {
                    db.run(
                        `INSERT INTO users (login, password_hash, salt, first_name, last_name, email, role_id) 
                         VALUES (?, ?, ?, ?, ?, ?, 
                         (SELECT role_id FROM roles WHERE role_name = 'Менеджер'))`,
                        ['manager', managerHash.hash, managerHash.salt, 'Петр', 'Петров', 'manager@bookonline.ru']
                    );
                    console.log('✅ Менеджер создан: manager / manager123');
                }
            });

            // Клиент
            const clientHash = hashPassword('client123');
            db.get('SELECT * FROM users WHERE login = ?', ['client'], (err, row) => {
                if (!row) {
                    db.run(
                        `INSERT INTO users (login, password_hash, salt, first_name, last_name, email, phone, address, role_id) 
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 
                         (SELECT role_id FROM roles WHERE role_name = 'Клиент'))`,
                        ['client', clientHash.hash, clientHash.salt, 'Сергей', 'Сергеев', 'client@bookonline.ru', '+7 (999) 000-00-03', 'ул. Примерная, д. 1, кв. 1']
                    );
                    console.log('✅ Клиент создан: client / client123');
                }
            });

            // Складской работник
            const warehouseHash = hashPassword('warehouse123');
            db.get('SELECT * FROM users WHERE login = ?', ['warehouse'], (err, row) => {
                if (!row) {
                    db.run(
                        `INSERT INTO users (login, password_hash, salt, first_name, last_name, email, phone, address, role_id) 
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 
                         (SELECT role_id FROM roles WHERE role_name = 'Складской работник'))`,
                        ['warehouse', warehouseHash.hash, warehouseHash.salt, 'Алексей', 'Складской', 'warehouse@bookonline.ru', '+7 (999) 000-00-04', 'г. Москва, склад №1']
                    );
                    console.log('✅ Складской работник создан: warehouse / warehouse123');
                }
            });

            // Добавляем тестовые книги
            const books = [
                ['Преступление и наказание', 'Фёдор Достоевский', '9785171204780', 450, 25, 'Классика русской литературы', 'Классика', 'book1.jpg'],
                ['Мастер и Маргарита', 'Михаил Булгаков', '9785171204766', 520, 18, 'Мистический роман', 'Классика', 'book2.jpg'],
                ['1984', 'Джордж Оруэлл', '9785171475234', 380, 30, 'Антиутопия', 'Фантастика', 'book3.jpg'],
                ['Гарри Поттер и философский камень', 'Джоан Роулинг', '9781781100219', 650, 15, 'Фэнтези для всех возрастов', 'Фэнтези', 'book4.jpg'],
                ['Маленький принц', 'Антуан де Сент-Экзюпери', '9785171204759', 280, 40, 'Философская сказка', 'Детская литература', 'book5.jpg'],
                ['Война и мир', 'Лев Толстой', '9785171204773', 890, 12, 'Эпический роман', 'Классика', 'book6.jpg'],
                ['Три товарища', 'Эрих Мария Ремарк', '9785171204797', 420, 22, 'Роман о дружбе и любви', 'Классика', 'book7.jpg'],
                ['Унесенные ветром', 'Маргарет Митчелл', '9785171204803', 560, 17, 'Исторический роман', 'Классика', 'book8.jpg']
            ];

            books.forEach(book => {
                db.run(
                    `INSERT OR IGNORE INTO books (title, author, isbn, price, quantity, description, category, cover_image) 
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                    book
                );
            });
            console.log('✅ Тестовые книги добавлены');

            // Добавляем тестовые заказы
            setTimeout(() => {
                // Получаем ID клиента
                db.get('SELECT user_id FROM users WHERE login = ?', ['client'], (err, client) => {
                    if (client) {
                        // Создаем тестовый заказ
                        const orderNumber = `ORD-${Date.now()}-001`;
                        const totalAmount = 450 + 520; // Преступление и наказание + Мастер и Маргарита
                        
                        db.run(
                            `INSERT INTO orders (order_number, user_id, total_amount, status, shipping_address, payment_method) 
                             VALUES (?, ?, ?, ?, ?, ?)`,
                            [orderNumber, client.user_id, totalAmount, 'новый', 'ул. Примерная, д. 1, кв. 1', 'карта'],
                            function(err) {
                                if (!err) {
                                    const orderId = this.lastID;
                                    
                                    // Добавляем товары в заказ
                                    db.get('SELECT book_id, price FROM books WHERE title = ?', ['Преступление и наказание'], (err, book1) => {
                                        if (book1) {
                                            db.run(
                                                `INSERT INTO order_items (order_id, book_id, quantity, price) 
                                                 VALUES (?, ?, ?, ?)`,
                                                [orderId, book1.book_id, 1, book1.price]
                                            );
                                        }
                                    });
                                    
                                    db.get('SELECT book_id, price FROM books WHERE title = ?', ['Мастер и Маргарита'], (err, book2) => {
                                        if (book2) {
                                            db.run(
                                                `INSERT INTO order_items (order_id, book_id, quantity, price) 
                                                 VALUES (?, ?, ?, ?)`,
                                                [orderId, book2.book_id, 1, book2.price]
                                            );
                                        }
                                    });
                                    
                                    console.log('✅ Тестовый заказ создан');
                                }
                            }
                        );
                    }
                });
            }, 500);

        }, 500);
    });
}

// ========== API ЭНДПОИНТЫ ==========

// 1. Аутентификация
app.post('/api/login', (req, res) => {
    const { login, password } = req.body;

    if (!login || !password) {
        return res.json({ 
            success: false, 
            message: 'Логин и пароль обязательны' 
        });
    }

    db.get(
        `SELECT u.*, r.role_name 
         FROM users u 
         JOIN roles r ON u.role_id = r.role_id 
         WHERE u.login = ? AND u.is_active = 1`,
        [login],
        (err, user) => {
            if (err || !user) {
                return res.json({ 
                    success: false, 
                    message: 'Пользователь не найден' 
                });
            }

            const isValid = verifyPassword(password, user.password_hash, user.salt);
            
            if (!isValid) {
                return res.json({ 
                    success: false, 
                    message: 'Неверный пароль' 
                });
            }

            res.json({
                success: true,
                user: {
                    id: user.user_id,
                    login: user.login,
                    firstName: user.first_name,
                    lastName: user.last_name,
                    role: user.role_name,
                    email: user.email,
                    phone: user.phone,
                    address: user.address,
                    createdAt: user.created_at
                },
                token: Buffer.from(`${user.user_id}:${Date.now()}`).toString('base64')
            });
        }
    );
});

// 2. Получить всех пользователей
app.get('/api/users', (req, res) => {
    db.all(
        `SELECT u.user_id, u.login, u.first_name, u.last_name, u.email, u.phone, 
                u.address, u.is_active, u.created_at, r.role_name
         FROM users u 
         JOIN roles r ON u.role_id = r.role_id 
         ORDER BY u.user_id`,
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 3. Создать пользователя
app.post('/api/users/create', (req, res) => {
    const { login, password, firstName, lastName, email, phone, address, role } = req.body;
    
    if (!login || !password || !firstName || !lastName || !email || !role) {
        return res.json({ 
            success: false, 
            message: 'Все обязательные поля должны быть заполнены' 
        });
    }

    db.get('SELECT * FROM users WHERE login = ?', [login], (err, existingUser) => {
        if (existingUser) {
            return res.json({ 
                success: false, 
                message: 'Пользователь с таким логином уже существует' 
            });
        }

        const passwordHash = hashPassword(password);

        db.run(
            `INSERT INTO users (login, password_hash, salt, first_name, last_name, email, phone, address, role_id) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 
             (SELECT role_id FROM roles WHERE role_name = ?))`,
            [login, passwordHash.hash, passwordHash.salt, firstName, lastName, email, phone || '', address || '', role],
            function(err) {
                if (err) {
                    return res.json({ 
                        success: false, 
                        message: 'Ошибка создания пользователя' 
                    });
                }
                
                res.json({ 
                    success: true, 
                    userId: this.lastID,
                    message: 'Пользователь успешно создан' 
                });
            }
        );
    });
});

// 4. Обновить пользователя
app.post('/api/users/update', (req, res) => {
    const { userId, login, firstName, lastName, email, phone, address, role, isActive } = req.body;
    
    if (!userId || !login || !firstName || !lastName || !email || !role) {
        return res.json({ 
            success: false, 
            message: 'Все обязательные поля должны быть заполнены' 
        });
    }

    db.run(
        `UPDATE users 
         SET login = ?, first_name = ?, last_name = ?, email = ?, phone = ?, address = ?,
             role_id = (SELECT role_id FROM roles WHERE role_name = ?), is_active = ?
         WHERE user_id = ?`,
        [login, firstName, lastName, email, phone || '', address || '', role, isActive ? 1 : 0, userId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка обновления пользователя' 
                });
            }
            
            res.json({ 
                success: true,
                message: 'Пользователь успешно обновлен' 
            });
        }
    );
});

// 5. Удалить пользователя
app.post('/api/users/delete', (req, res) => {
    const { userId } = req.body;
    
    if (!userId) {
        return res.json({ 
            success: false, 
            message: 'ID пользователя обязателен' 
        });
    }

    db.run('DELETE FROM users WHERE user_id = ?', [userId], function(err) {
        if (err) {
            return res.json({ 
                success: false, 
                message: 'Ошибка удаления пользователя' 
            });
        }
        
        res.json({ 
            success: true,
            message: 'Пользователь успешно удален' 
        });
    });
});

// 6. Получить статистику для отчетов
app.get('/api/reports/stats', (req, res) => {
    db.serialize(() => {
        const stats = {};
        
        // Статистика пользователей
        db.get('SELECT COUNT(*) as total_users FROM users', (err, row) => {
            if (!err) stats.totalUsers = row.total_users;
        });
        
        db.get('SELECT COUNT(*) as active_users FROM users WHERE is_active = 1', (err, row) => {
            if (!err) stats.activeUsers = row.active_users;
        });
        
        db.get('SELECT COUNT(*) as total_orders FROM orders', (err, row) => {
            if (!err) stats.totalOrders = row.total_orders;
        });
        
        db.get('SELECT COUNT(*) as total_books FROM books', (err, row) => {
            if (!err) stats.totalBooks = row.total_books;
        });
        
        db.get('SELECT SUM(quantity) as total_books_quantity FROM books', (err, row) => {
            if (!err) stats.totalBooksQuantity = row.total_books_quantity || 0;
        });
        
        db.get('SELECT SUM(total_amount) as total_revenue FROM orders', (err, row) => {
            if (!err) stats.totalRevenue = row.total_revenue || 0;
        });
        
        // Распределение по ролям
        db.all(
            `SELECT r.role_name, COUNT(u.user_id) as count 
             FROM roles r 
             LEFT JOIN users u ON r.role_id = u.role_id 
             GROUP BY r.role_name`,
            (err, rows) => {
                if (!err) stats.rolesDistribution = rows;
                
                // После сбора всех данных отправляем ответ
                setTimeout(() => {
                    res.json(stats);
                }, 100);
            }
        );
    });
});

// 7. Генерация PDF отчета с поддержкой кириллицы
app.get('/api/reports/pdf', (req, res) => {
    const doc = new PDFDocument({
        margins: { top: 50, bottom: 50, left: 50, right: 50 }
    });
    
    const filename = `report_${new Date().toISOString().split('T')[0]}.pdf`;
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    
    doc.pipe(res);
    
    // Заголовок
    doc.fontSize(25).text('Отчет "Книга Онлайн"', { align: 'center' });
    doc.moveDown();
    doc.fontSize(12).text(`Дата генерации: ${new Date().toLocaleDateString('ru-RU')}`, { align: 'center' });
    doc.moveDown(2);
    
    // Сбор статистики
    db.serialize(() => {
        // Общая статистика
        doc.fontSize(16).text('Общая статистика:', { underline: true });
        doc.moveDown();
        
        db.get('SELECT COUNT(*) as total FROM users', (err, row) => {
            doc.fontSize(12).text(`Всего пользователей: ${row.total}`);
        });
        
        db.get('SELECT COUNT(*) as total FROM books', (err, row) => {
            doc.text(`Всего книг в каталоге: ${row.total}`);
        });
        
        db.get('SELECT COUNT(*) as total FROM orders', (err, row) => {
            doc.text(`Всего заказов: ${row.total}`);
        });
        
        db.get('SELECT SUM(total_amount) as revenue FROM orders', (err, row) => {
            doc.text(`Общая выручка: ${(row.revenue || 0).toFixed(2)} руб.`);
        });
        
        doc.moveDown();
        
        // Пользователи по ролям
        doc.fontSize(16).text('Распределение пользователей по ролям:', { underline: true });
        doc.moveDown();
        
        db.all(
            `SELECT r.role_name, COUNT(u.user_id) as count 
             FROM roles r 
             LEFT JOIN users u ON r.role_id = u.role_id 
             GROUP BY r.role_name`,
            (err, rows) => {
                rows.forEach(row => {
                    doc.fontSize(12).text(`${row.role_name}: ${row.count} пользователей`);
                });
                
                doc.moveDown();
                
                // Список пользователей
                doc.fontSize(16).text('Список пользователей:', { underline: true });
                doc.moveDown();
                
                db.all(
                    `SELECT u.login, u.first_name, u.last_name, u.email, r.role_name, 
                            u.created_at, CASE WHEN u.is_active = 1 THEN 'Активен' ELSE 'Неактивен' END as status
                     FROM users u 
                     JOIN roles r ON u.role_id = r.role_id 
                     ORDER BY u.created_at DESC`,
                    (err, users) => {
                        users.forEach((user, index) => {
                            // Конвертируем время в UTC+7
                            const date = new Date(user.created_at);
                            const utc7Date = new Date(date.getTime() + (7 * 60 * 60 * 1000));
                            
                            doc.fontSize(10).text(`${index + 1}. ${user.first_name} ${user.last_name} (${user.login})`);
                            doc.fontSize(8).text(`   Роль: ${user.role_name}, Email: ${user.email}, Статус: ${user.status}`);
                            doc.fontSize(8).text(`   Дата регистрации: ${utc7Date.toLocaleDateString('ru-RU')} ${utc7Date.toLocaleTimeString('ru-RU', {hour: '2-digit', minute:'2-digit'})}`);
                            doc.moveDown(0.5);
                        });
                        
                        doc.end();
                    }
                );
            }
        );
    });
});

// 8. Получить все книги
app.get('/api/books', (req, res) => {
    db.all('SELECT * FROM books ORDER BY title', (err, rows) => {
        if (err) {
            return res.json([]);
        }
        res.json(rows || []);
    });
});

// 9. Создать книгу
app.post('/api/books/create', (req, res) => {
    const { title, author, isbn, price, quantity, description, category, cover_image } = req.body;
    
    if (!title || !author || !price) {
        return res.json({ 
            success: false, 
            message: 'Название, автор и цена обязательны' 
        });
    }

    db.run(
        `INSERT INTO books (title, author, isbn, price, quantity, description, category, cover_image) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [title, author, isbn || '', price, quantity || 0, description || '', category || '', cover_image || ''],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка создания книги: ' + err.message 
                });
            }
            
            res.json({ 
                success: true, 
                bookId: this.lastID,
                message: 'Книга успешно добавлена' 
            });
        }
    );
});

// 10. Обновить книгу
app.post('/api/books/update', (req, res) => {
    const { bookId, title, author, isbn, price, quantity, description, category, cover_image } = req.body;
    
    if (!bookId || !title || !author || !price) {
        return res.json({ 
            success: false, 
            message: 'Все обязательные поля должны быть заполнены' 
        });
    }

    db.run(
        `UPDATE books 
         SET title = ?, author = ?, isbn = ?, price = ?, quantity = ?, description = ?, category = ?, cover_image = ?
         WHERE book_id = ?`,
        [title, author, isbn || '', price, quantity || 0, description || '', category || '', cover_image || '', bookId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка обновления книги' 
                });
            }
            
            res.json({ 
                success: true,
                message: 'Книга успешно обновлена' 
            });
        }
    );
});

// 11. Удалить книгу
app.post('/api/books/delete', (req, res) => {
    const { bookId } = req.body;
    
    if (!bookId) {
        return res.json({ 
            success: false, 
            message: 'ID книги обязателен' 
        });
    }

    db.run('DELETE FROM books WHERE book_id = ?', [bookId], function(err) {
        if (err) {
            return res.json({ 
                success: false, 
                message: 'Ошибка удаления книги' 
            });
        }
        
        res.json({ 
            success: true,
            message: 'Книга успешно удалена' 
        });
    });
});

// 12. Получить заказы пользователя
app.get('/api/orders/user/:userId', (req, res) => {
    const userId = req.params.userId;
    
    db.all(
        `SELECT o.*, 
                (SELECT COUNT(*) FROM order_items WHERE order_id = o.order_id) as items_count
         FROM orders o 
         WHERE o.user_id = ? 
         ORDER BY o.created_at DESC`,
        [userId],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 13. Получить все заказы (для менеджера/директора/складского работника)
app.get('/api/orders', (req, res) => {
    db.all(
        `SELECT o.*, u.first_name, u.last_name, u.email,
                (SELECT COUNT(*) FROM order_items WHERE order_id = o.order_id) as items_count
         FROM orders o 
         LEFT JOIN users u ON o.user_id = u.user_id 
         ORDER BY o.created_at DESC`,
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 14. Создать заказ
app.post('/api/orders/create', (req, res) => {
    const { userId, items, shippingAddress, paymentMethod, notes } = req.body;
    
    if (!userId || !items || items.length === 0) {
        return res.json({ 
            success: false, 
            message: 'Пользователь и товары обязательны' 
        });
    }

    // Рассчитываем общую сумму
    const totalAmount = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    db.serialize(() => {
        // Создаем заказ
        db.run(
            `INSERT INTO orders (order_number, user_id, total_amount, shipping_address, payment_method, notes) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [orderNumber, userId, totalAmount, shippingAddress || '', paymentMethod || 'карта', notes || ''],
            function(err) {
                if (err) {
                    return res.json({ 
                        success: false, 
                        message: 'Ошибка создания заказа' 
                    });
                }
                
                const orderId = this.lastID;
                
                // Добавляем товары заказа
                const stmt = db.prepare(
                    `INSERT INTO order_items (order_id, book_id, quantity, price) 
                     VALUES (?, ?, ?, ?)`
                );
                
                items.forEach(item => {
                    stmt.run(orderId, item.bookId, item.quantity, item.price);
                });
                
                stmt.finalize((err) => {
                    if (err) {
                        return res.json({ 
                            success: false, 
                            message: 'Ошибка добавления товаров в заказ' 
                        });
                    }
                    
                    // Создаем уведомление для пользователя
                    db.run(
                        `INSERT INTO notifications (user_id, title, message, type, related_id, related_type) 
                         VALUES (?, ?, ?, ?, ?, ?)`,
                        [userId, 'Новый заказ создан', `Ваш заказ #${orderNumber} на сумму ${totalAmount} руб. успешно оформлен.`, 'order', orderId, 'order']
                    );
                    
                    res.json({ 
                        success: true, 
                        orderId: orderId,
                        orderNumber: orderNumber,
                        message: 'Заказ успешно создан' 
                    });
                });
            }
        );
    });
});

// 15. Обновить статус заказа
app.post('/api/orders/update-status', (req, res) => {
    const { orderId, status } = req.body;
    
    if (!orderId || !status) {
        return res.json({ 
            success: false, 
            message: 'ID заказа и статус обязательны' 
        });
    }

    db.serialize(() => {
        // Обновляем статус заказа
        db.run(
            `UPDATE orders SET status = ? WHERE order_id = ?`,
            [status, orderId],
            function(err) {
                if (err) {
                    return res.json({ 
                        success: false, 
                        message: 'Ошибка обновления статуса заказа' 
                    });
                }
                
                // Получаем информацию о заказе для создания уведомления
                db.get(
                    `SELECT user_id, order_number FROM orders WHERE order_id = ?`,
                    [orderId],
                    (err, order) => {
                        if (order && order.user_id) {
                            // Создаем уведомление для пользователя
                            const statusTexts = {
                                'новый': 'Новый',
                                'в обработке': 'В обработке',
                                'собирается': 'Собирается',
                                'упакован': 'Упакован',
                                'отправлен': 'Отправлен',
                                'доставлен': 'Доставлен',
                                'отменен': 'Отменен'
                            };
                            
                            db.run(
                                `INSERT INTO notifications (user_id, title, message, type, related_id, related_type) 
                                 VALUES (?, ?, ?, ?, ?, ?)`,
                                [order.user_id, 'Статус заказа изменен', 
                                 `Статус вашего заказа #${order.order_number} изменен на "${statusTexts[status] || status}".`, 
                                 'order', orderId, 'order']
                            );
                        }
                        
                        res.json({ 
                            success: true,
                            message: 'Статус заказа успешно обновлен' 
                        });
                    }
                );
            }
        );
    });
});

// 16. Получить детали заказа
app.get('/api/orders/:orderId/items', (req, res) => {
    const orderId = req.params.orderId;
    
    db.all(
        `SELECT oi.*, b.title, b.author, b.isbn, b.cover_image
         FROM order_items oi
         JOIN books b ON oi.book_id = b.book_id
         WHERE oi.order_id = ?`,
        [orderId],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 17. Получить всех клиентов
app.get('/api/customers', (req, res) => {
    db.all(
        `SELECT u.*, r.role_name,
                (SELECT COUNT(*) FROM orders WHERE user_id = u.user_id) as orders_count,
                (SELECT SUM(total_amount) FROM orders WHERE user_id = u.user_id) as total_spent
         FROM users u 
         JOIN roles r ON u.role_id = r.role_id 
         WHERE r.role_name = 'Клиент'
         ORDER BY u.created_at DESC`,
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 18. Получить уведомления пользователя
app.get('/api/notifications/user/:userId', (req, res) => {
    const userId = req.params.userId;
    
    db.all(
        `SELECT * FROM notifications 
         WHERE user_id = ? 
         ORDER BY created_at DESC`,
        [userId],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 19. Отметить уведомление как прочитанное
app.post('/api/notifications/mark-read', (req, res) => {
    const { notificationId } = req.body;
    
    if (!notificationId) {
        return res.json({ 
            success: false, 
            message: 'ID уведомления обязателен' 
        });
    }

    db.run(
        `UPDATE notifications SET is_read = 1 WHERE notification_id = ?`,
        [notificationId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка обновления уведомления' 
                });
            }
            
            res.json({ 
                success: true,
                message: 'Уведомление отмечено как прочитанное' 
            });
        }
    );
});

// 20. Отметить все уведомления как прочитанные
app.post('/api/notifications/mark-all-read', (req, res) => {
    const { userId } = req.body;
    
    if (!userId) {
        return res.json({ 
            success: false, 
            message: 'ID пользователя обязателен' 
        });
    }

    db.run(
        `UPDATE notifications SET is_read = 1 WHERE user_id = ?`,
        [userId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка обновления уведомлений' 
                });
            }
            
            res.json({ 
                success: true,
                message: 'Все уведомления отмечены как прочитанные' 
            });
        }
    );
});

// 21. Удалить уведомление
app.post('/api/notifications/delete', (req, res) => {
    const { notificationId } = req.body;
    
    if (!notificationId) {
        return res.json({ 
            success: false, 
            message: 'ID уведомления обязателен' 
        });
    }

    db.run('DELETE FROM notifications WHERE notification_id = ?', [notificationId], function(err) {
        if (err) {
            return res.json({ 
                success: false, 
                message: 'Ошибка удаления уведомления' 
            });
        }
        
        res.json({ 
            success: true,
            message: 'Уведомление успешно удалено' 
        });
    });
});

// 22. Отправить сообщение клиенту (от менеджера)
app.post('/api/notifications/send-message', (req, res) => {
    const { userId, title, message, senderId } = req.body;
    
    if (!userId || !title || !message) {
        return res.json({ 
            success: false, 
            message: 'Пользователь, заголовок и сообщение обязательны' 
        });
    }

    db.run(
        `INSERT INTO notifications (user_id, title, message, type, related_id, related_type) 
         VALUES (?, ?, ?, 'message', ?, 'manager_message')`,
        [userId, title, message, senderId || 0],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка отправки сообщения' 
                });
            }
            
            res.json({ 
                success: true,
                message: 'Сообщение успешно отправлено' 
            });
        }
    );
});

// 23. Складские операции - Приемка товара
app.post('/api/warehouse/receive', (req, res) => {
    const { bookId, quantity, reason, notes, userId } = req.body;
    
    if (!bookId || !quantity || quantity <= 0) {
        return res.json({ 
            success: false, 
            message: 'ID книги и количество обязательны' 
        });
    }

    db.serialize(() => {
        // Получаем текущее количество книги
        db.get('SELECT quantity FROM books WHERE book_id = ?', [bookId], (err, book) => {
            if (err || !book) {
                return res.json({ 
                    success: false, 
                    message: 'Книга не найдена' 
                });
            }
            
            const newQuantity = book.quantity + quantity;
            
            // Обновляем количество книги
            db.run(
                `UPDATE books SET quantity = ? WHERE book_id = ?`,
                [newQuantity, bookId],
                function(err) {
                    if (err) {
                        return res.json({ 
                            success: false, 
                            message: 'Ошибка обновления количества книги' 
                        });
                    }
                    
                    // Записываем операцию в журнал
                    db.run(
                        `INSERT INTO warehouse_operations (book_id, quantity, operation_type, reason, notes, user_id) 
                         VALUES (?, ?, 'приемка', ?, ?, ?)`,
                        [bookId, quantity, reason || '', notes || '', userId || null],
                        function(err) {
                            if (err) {
                                console.error('Ошибка записи операции:', err);
                            }
                            
                            res.json({ 
                                success: true,
                                message: `Принято ${quantity} шт. товара. Новое количество: ${newQuantity} шт.` 
                            });
                        }
                    );
                }
            );
        });
    });
});

// 24. Складские операции - Списание товара
app.post('/api/warehouse/write-off', (req, res) => {
    const { bookId, quantity, reason, notes, userId } = req.body;
    
    if (!bookId || !quantity || quantity <= 0 || !reason) {
        return res.json({ 
            success: false, 
            message: 'ID книги, количество и причина обязательны' 
        });
    }

    db.serialize(() => {
        // Получаем текущее количество книги
        db.get('SELECT quantity, title FROM books WHERE book_id = ?', [bookId], (err, book) => {
            if (err || !book) {
                return res.json({ 
                    success: false, 
                    message: 'Книга не найдена' 
                });
            }
            
            if (book.quantity < quantity) {
                return res.json({ 
                    success: false, 
                    message: `Недостаточно товара на складе. Доступно: ${book.quantity} шт., требуется списать: ${quantity} шт.` 
                });
            }
            
            const newQuantity = book.quantity - quantity;
            
            // Обновляем количество книги
            db.run(
                `UPDATE books SET quantity = ? WHERE book_id = ?`,
                [newQuantity, bookId],
                function(err) {
                    if (err) {
                        return res.json({ 
                            success: false, 
                            message: 'Ошибка обновления количества книги' 
                        });
                    }
                    
                    // Записываем операцию в журнал
                    db.run(
                        `INSERT INTO warehouse_operations (book_id, quantity, operation_type, reason, notes, user_id) 
                         VALUES (?, ?, 'списание', ?, ?, ?)`,
                        [bookId, quantity, reason, notes || '', userId || null],
                        function(err) {
                            if (err) {
                                console.error('Ошибка записи операции:', err);
                            }
                            
                            res.json({ 
                                success: true,
                                message: `Списано ${quantity} шт. товара "${book.title}". Новое количество: ${newQuantity} шт.` 
                            });
                        }
                    );
                }
            );
        });
    });
});

// 25. Складские операции - Получить историю операций
app.get('/api/warehouse/operations', (req, res) => {
    const { bookId, limit = 100 } = req.query;
    
    let query = `
        SELECT wo.*, b.title, b.author, u.login as user_login
        FROM warehouse_operations wo
        JOIN books b ON wo.book_id = b.book_id
        LEFT JOIN users u ON wo.user_id = u.user_id
    `;
    
    let params = [];
    
    if (bookId) {
        query += ' WHERE wo.book_id = ?';
        params.push(bookId);
    }
    
    query += ' ORDER BY wo.created_at DESC LIMIT ?';
    params.push(parseInt(limit));
    
    db.all(query, params, (err, rows) => {
        if (err) {
            return res.json([]);
        }
        res.json(rows || []);
    });
});

// 26. Складские операции - Получить статистику по складу
app.get('/api/warehouse/stats', (req, res) => {
    db.serialize(() => {
        const stats = {};
        
        // Общее количество книг на складе
        db.get('SELECT SUM(quantity) as total_books FROM books', (err, row) => {
            if (!err) stats.totalBooks = row.total_books || 0;
        });
        
        // Количество книг с низким запасом
        db.get('SELECT COUNT(*) as low_stock_books FROM books WHERE quantity > 0 AND quantity < 10', (err, row) => {
            if (!err) stats.lowStockBooks = row.low_stock_books || 0;
        });
        
        // Количество книг отсутствующих на складе
        db.get('SELECT COUNT(*) as out_of_stock_books FROM books WHERE quantity = 0', (err, row) => {
            if (!err) stats.outOfStockBooks = row.out_of_stock_books || 0;
        });
        
        // Общая стоимость товаров на складе
        db.get('SELECT SUM(price * quantity) as total_value FROM books', (err, row) => {
            if (!err) stats.totalValue = row.total_value || 0;
        });
        
        // Количество операций за сегодня
        const today = new Date().toISOString().split('T')[0];
        db.get(
            'SELECT COUNT(*) as today_operations FROM warehouse_operations WHERE DATE(created_at) = ?',
            [today],
            (err, row) => {
                if (!err) stats.todayOperations = row.today_operations || 0;
                
                // После сбора всех данных отправляем ответ
                setTimeout(() => {
                    res.json(stats);
                }, 100);
            }
        );
    });
});

// 27. Поиск книги по ISBN
app.get('/api/books/search/isbn/:isbn', (req, res) => {
    const isbn = req.params.isbn;
    
    db.get(
        `SELECT * FROM books WHERE isbn = ?`,
        [isbn],
        (err, row) => {
            if (err || !row) {
                return res.json({ 
                    success: false, 
                    message: 'Книга не найдена' 
                });
            }
            
            res.json({
                success: true,
                book: row
            });
        }
    );
});

// 28. Поиск книги по названию или автору
app.get('/api/books/search/:query', (req, res) => {
    const query = `%${req.params.query}%`;
    
    db.all(
        `SELECT * FROM books 
         WHERE title LIKE ? OR author LIKE ? 
         ORDER BY title`,
        [query, query],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 29. Получить заказы по статусу (для склада)
app.get('/api/warehouse/orders/:status', (req, res) => {
    const status = req.params.status;
    
    db.all(
        `SELECT o.*, u.first_name, u.last_name, u.email,
                (SELECT COUNT(*) FROM order_items WHERE order_id = o.order_id) as items_count
         FROM orders o 
         LEFT JOIN users u ON o.user_id = u.user_id 
         WHERE o.status = ?
         ORDER BY o.created_at`,
        [status],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// 30. Обновить несколько заказов сразу (для массовой обработки)
app.post('/api/warehouse/orders/bulk-update', (req, res) => {
    const { orderIds, status } = req.body;
    
    if (!orderIds || !orderIds.length || !status) {
        return res.json({ 
            success: false, 
            message: 'ID заказов и статус обязательны' 
        });
    }

    const placeholders = orderIds.map(() => '?').join(',');
    
    db.run(
        `UPDATE orders SET status = ? WHERE order_id IN (${placeholders})`,
        [status, ...orderIds],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка обновления заказов' 
                });
            }
            
            res.json({ 
                success: true,
                updatedCount: this.changes,
                message: `Статус ${this.changes} заказов успешно обновлен на "${status}"` 
            });
        }
    );
});
// 31. Получить текущее время UTC+7
app.get('/api/current-time', (req, res) => {
    const now = new Date();
    const utc7Time = new Date(now.getTime() + (7 * 60 * 60 * 1000));
    
    res.json({
        success: true,
        time: utc7Time.toISOString(),
        formatted: utc7Time.toLocaleString('ru-RU', { 
            timeZone: 'UTC',
            hour12: false 
        })
    });
});

// 32. Получить книги для гостевого доступа
app.get('/api/books/guest', (req, res) => {
    db.all('SELECT book_id, title, author, price, category, description FROM books WHERE quantity > 0 ORDER BY title', (err, rows) => {
        if (err) {
            return res.json([]);
        }
        res.json(rows || []);
    });
});

// 33. Работа с корзиной
// Добавить в корзину
app.post('/api/cart/add', (req, res) => {
    const { userId, bookId, quantity = 1 } = req.body;
    
    if (!userId || !bookId) {
        return res.json({ 
            success: false, 
            message: 'ID пользователя и книги обязательны' 
        });
    }
    
    // Проверяем, есть ли книга в корзине
    db.get(
        'SELECT * FROM cart_items WHERE user_id = ? AND book_id = ?',
        [userId, bookId],
        (err, existingItem) => {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка проверки корзины' 
                });
            }
            
            if (existingItem) {
                // Обновляем количество
                db.run(
                    'UPDATE cart_items SET quantity = quantity + ? WHERE cart_item_id = ?',
                    [quantity, existingItem.cart_item_id],
                    function(err) {
                        if (err) {
                            return res.json({ 
                                success: false, 
                                message: 'Ошибка обновления корзины' 
                            });
                        }
                        res.json({ 
                            success: true,
                            message: 'Книга добавлена в корзину' 
                        });
                    }
                );
            } else {
                // Добавляем новую запись
                db.run(
                    'INSERT INTO cart_items (user_id, book_id, quantity) VALUES (?, ?, ?)',
                    [userId, bookId, quantity],
                    function(err) {
                        if (err) {
                            return res.json({ 
                                success: false, 
                                message: 'Ошибка добавления в корзину' 
                            });
                        }
                        res.json({ 
                            success: true,
                            message: 'Книга добавлена в корзину' 
                        });
                    }
                );
            }
        }
    );
});


// Получить корзину пользователя
app.get('/api/cart/user/:userId', (req, res) => {
    const userId = req.params.userId;
    
    db.all(
        `SELECT ci.*, b.title, b.author, b.price, b.cover_image,
                (b.price * ci.quantity) as total_price
         FROM cart_items ci
         JOIN books b ON ci.book_id = b.book_id
         WHERE ci.user_id = ?`,
        [userId],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});

// Обновить количество в корзине
app.post('/api/cart/update', (req, res) => {
    const { cartItemId, quantity } = req.body;
    
    if (!cartItemId || !quantity || quantity < 1) {
        return res.json({ 
            success: false, 
            message: 'ID элемента корзины и количество обязательны' 
        });
    }
    
    db.run(
        'UPDATE cart_items SET quantity = ? WHERE cart_item_id = ?',
        [quantity, cartItemId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка обновления корзины' 
                });
            }
            res.json({ 
                success: true,
                message: 'Корзина обновлена' 
            });
        }
    );
});

// Удалить из корзины
app.post('/api/cart/remove', (req, res) => {
    const { cartItemId } = req.body;
    
    if (!cartItemId) {
        return res.json({ 
            success: false, 
            message: 'ID элемента корзины обязателен' 
        });
    }
    
    db.run(
        'DELETE FROM cart_items WHERE cart_item_id = ?',
        [cartItemId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка удаления из корзины' 
                });
            }
            res.json({ 
                success: true,
                message: 'Книга удалена из корзины' 
            });
        }
    );
});

// Очистить корзину пользователя
app.post('/api/cart/clear', (req, res) => {
    const { userId } = req.body;
    
    if (!userId) {
        return res.json({ 
            success: false, 
            message: 'ID пользователя обязателен' 
        });
    }
    
    db.run(
        'DELETE FROM cart_items WHERE user_id = ?',
        [userId],
        function(err) {
            if (err) {
                return res.json({ 
                    success: false, 
                    message: 'Ошибка очистки корзины' 
                });
            }
            res.json({ 
                success: true,
                message: 'Корзина очищена' 
            });
        }
    );
});

// 34. Регистрация нового пользователя
app.post('/api/register', (req, res) => {
    const { login, password, firstName, lastName, email, phone, address } = req.body;
    
    if (!login || !password || !firstName || !lastName || !email) {
        return res.json({ 
            success: false, 
            message: 'Все обязательные поля должны быть заполнены' 
        });
    }
    
    // Проверка существования пользователя
    db.get('SELECT * FROM users WHERE login = ? OR email = ?', [login, email], (err, existingUser) => {
        if (existingUser) {
            return res.json({ 
                success: false, 
                message: 'Пользователь с таким логином или email уже существует' 
            });
        }
        
        const passwordHash = hashPassword(password);
        
        db.run(
            `INSERT INTO users (login, password_hash, salt, first_name, last_name, email, phone, address, role_id) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 
             (SELECT role_id FROM roles WHERE role_name = 'Клиент'))`,
            [login, passwordHash.hash, passwordHash.salt, firstName, lastName, email, phone || '', address || ''],
            function(err) {
                if (err) {
                    return res.json({ 
                        success: false, 
                        message: 'Ошибка регистрации пользователя' 
                    });
                }
                
                res.json({ 
                    success: true,
                    userId: this.lastID,
                    message: 'Пользователь успешно зарегистрирован' 
                });
            }
        );
    });
});

// 35. Получить заказы с деталями для клиента
app.get('/api/user/:userId/orders/details', (req, res) => {
    const userId = req.params.userId;
    
    db.all(
        `SELECT o.*,
                (SELECT GROUP_CONCAT(b.title, ', ') 
                 FROM order_items oi 
                 JOIN books b ON oi.book_id = b.book_id 
                 WHERE oi.order_id = o.order_id) as book_titles,
                (SELECT SUM(oi.quantity) 
                 FROM order_items oi 
                 WHERE oi.order_id = o.order_id) as total_items
         FROM orders o 
         WHERE o.user_id = ? 
         ORDER BY o.created_at DESC`,
        [userId],
        (err, rows) => {
            if (err) {
                return res.json([]);
            }
            res.json(rows || []);
        }
    );
});
// ========== СТАТИЧЕСКИЕ СТРАНИЦЫ ==========

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/login.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/admin_panel.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin_panel.html'));
});

app.get('/manager_panel.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'manager_panel.html'));
});

app.get('/client_panel.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'client_panel.html'));
});

app.get('/warehouse_panel.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'warehouse_panel.html'));
});

app.get('/warehouse_orders.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'warehouse_orders.html'));
});

app.get('/warehouse_inventory.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'warehouse_inventory.html'));
});

app.get('/warehouse_customers.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'warehouse_customers.html'));
});

app.get('/catalog.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'catalog.html'));
});

app.get('/orders.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'orders.html'));
});

app.get('/customers.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'customers.html'));
});
app.get('/guest_panel.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'guest_panel.html'));
});

// Запуск сервера
app.listen(PORT, () => {
    console.log('\n' + '='.repeat(60));
    console.log('🚀 СИСТЕМА "КНИГА ОНЛАЙН" ЗАПУЩЕНА');
    console.log('='.repeat(60));
    console.log(`📍 Адрес: http://localhost:${PORT}`);
    console.log('📂 Папка проекта:', __dirname);
    console.log('\n👥 ТЕСТОВЫЕ ПОЛЬЗОВАТЕЛИ:');
    console.log('   👑 Директор:         login: director,   password: admin123');
    console.log('   👔 Менеджер:         login: manager,    password: manager123');
    console.log('   👤 Клиент:           login: client,     password: client123');
    console.log('   📦 Складской работник: login: warehouse, password: warehouse123');
    console.log('\n📊 ПОДДЕРЖКА РУССКОГО ЯЗЫКА В PDF ОТЧЕТАХ АКТИВИРОВАНА');
    console.log('📦 ДОБАВЛЕНА ПАНЕЛЬ СКЛАДСКОГО РАБОТНИКА');
    console.log('='.repeat(60));
});